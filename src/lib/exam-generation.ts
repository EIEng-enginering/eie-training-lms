import { CourseStatus, Difficulty, ModuleStatus, Prisma, QuestionStatus, QuestionType } from "@prisma/client";
import { manualExamReviewNotice } from "./exam-management";
import { ensureCourseExamForCourse, ensureModuleExamForModule } from "./exam-provisioning";
import { parseExtractedSlideDeck, type ExtractedSlideDeck } from "./pptx";
import { prisma } from "./prisma";

type KnowledgePoint = {
  topic: string;
  statement: string;
  sourceReference: string;
  difficulty: Difficulty;
};

type GeneratedQuestion = {
  type: QuestionType;
  text: string;
  optionsJson: string[];
  correctAnswerJson: string[];
  explanation: string;
  sourceReference: string;
  difficulty: Difficulty;
  status: QuestionStatus;
};

const falseStatementTemplates = [
  "is described as optional and unrelated to operational safety decisions.",
  "only matters after an incident has fully concluded.",
  "removes the need for verification, monitoring, or follow-up action.",
  "is excluded from emergency response and operating planning.",
];

const genericDistractors = [
  "It is only relevant once an incident investigation has already finished.",
  "It removes the need for barrier checks, monitoring, and operational follow-up.",
  "It is used only for commercial reporting rather than safety decisions.",
  "It is not considered during planning, operations, or emergency response.",
];

function sanitiseText(input: string) {
  return input
    .replace(/\s+/g, " ")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .trim();
}

function withPeriod(input: string) {
  const text = sanitiseText(input).replace(/[.;:,\s]+$/g, "");
  return /[!?]$/u.test(text) ? text : `${text}.`;
}

function splitSentences(input: string) {
  return sanitiseText(input)
    .split(/(?<=[.!?])\s+/u)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length >= 24);
}

function buildDifficulty(index: number, total: number) {
  if (index >= Math.floor(total * 0.75)) {
    return Difficulty.ADVANCED;
  }

  if (index >= Math.floor(total * 0.35)) {
    return Difficulty.INTERMEDIATE;
  }

  return Difficulty.FOUNDATION;
}

function buildSourceReference(slideNumber: number, title: string) {
  return `Slide ${slideNumber}: ${title}`;
}

export function buildKnowledgePointsFromDeck(deck: ExtractedSlideDeck, fallbackTitle: string) {
  const points: KnowledgePoint[] = [];
  const seenStatements = new Set<string>();
  const totalSlides = deck.slides.length;

  deck.slides.forEach((slide, slideIndex) => {
    const topic = sanitiseText(slide.title || `${fallbackTitle} slide ${slide.slideNumber}`);
    const sourceReference = buildSourceReference(slide.slideNumber, topic);
    const noteSentences = slide.notes.flatMap(splitSentences);
    const bulletStatements = slide.bulletPoints
      .map((bullet) => withPeriod(`${topic}: ${sanitiseText(bullet)}`))
      .filter((bullet) => bullet.length >= 24);
    const titleStatement = topic ? [withPeriod(`${topic} is covered in this module`)] : [];
    const candidates = [...noteSentences.map(withPeriod), ...bulletStatements, ...titleStatement];
    const difficulty = buildDifficulty(slideIndex, totalSlides);

    for (const candidate of candidates.slice(0, 5)) {
      const normalised = candidate.toLowerCase();

      if (seenStatements.has(normalised)) {
        continue;
      }

      seenStatements.add(normalised);
      points.push({
        topic,
        statement: candidate,
        sourceReference,
        difficulty,
      });
    }
  });

  return points.length
    ? points
    : [
        {
          topic: fallbackTitle,
          statement: withPeriod(`${fallbackTitle} is covered in the uploaded training material`),
          sourceReference: fallbackTitle,
          difficulty: Difficulty.FOUNDATION,
        },
      ];
}

function rotateArray<T>(items: T[], offset: number) {
  if (!items.length) {
    return items;
  }

  const normalisedOffset = ((offset % items.length) + items.length) % items.length;
  return [...items.slice(normalisedOffset), ...items.slice(0, normalisedOffset)];
}

function ensureUniqueOptions(options: string[], optionCount: number, topic: string) {
  const unique = [...new Set(options.map(withPeriod))];

  while (unique.length < optionCount) {
    const fallback = genericDistractors[(unique.length - 1) % genericDistractors.length];
    unique.push(withPeriod(`${topic} ${fallback}`));
  }

  return unique.slice(0, optionCount);
}

function buildMultipleChoiceQuestion(points: KnowledgePoint[], index: number) {
  const point = points[index % points.length];
  const distractorPool = points
    .filter((candidate, candidateIndex) => candidateIndex !== index % points.length)
    .map((candidate) => candidate.statement)
    .filter((statement) => statement !== point.statement);
  const rotatedDistractors = rotateArray(distractorPool, index);
  const topic = point.topic || "the module material";
  const options = ensureUniqueOptions(
    [point.statement, ...rotatedDistractors.slice(0, 4)],
    5,
    topic,
  );

  return {
    type: QuestionType.MULTIPLE_CHOICE,
    text: `Which statement best matches the training material about ${topic}?`,
    optionsJson: rotateArray(options, index + 1),
    correctAnswerJson: [withPeriod(point.statement)],
    explanation: `${point.sourceReference} explains that ${withPeriod(point.statement)}`,
    sourceReference: point.sourceReference,
    difficulty: point.difficulty,
    status: QuestionStatus.PUBLISHED,
  } satisfies GeneratedQuestion;
}

function buildTrueFalseQuestion(points: KnowledgePoint[], index: number) {
  const point = points[index % points.length];
  const topic = point.topic || "the module material";
  const useTrueStatement = index % 2 === 0;
  const falseTemplate = falseStatementTemplates[index % falseStatementTemplates.length];
  const statement = useTrueStatement
    ? withPeriod(point.statement)
    : withPeriod(`${topic} ${falseTemplate}`);

  return {
    type: QuestionType.TRUE_FALSE,
    text: `True or false: ${statement}`,
    optionsJson: ["True", "False"],
    correctAnswerJson: [useTrueStatement ? "True" : "False"],
    explanation: `${point.sourceReference} shows that ${withPeriod(point.statement)}`,
    sourceReference: point.sourceReference,
    difficulty: point.difficulty,
    status: QuestionStatus.PUBLISHED,
  } satisfies GeneratedQuestion;
}

export function buildQuestionSet(input: {
  points: KnowledgePoint[];
  questionCount: number;
}) {
  const questions: GeneratedQuestion[] = [];

  for (let index = 0; index < input.questionCount; index += 1) {
    if (index % 4 === 3) {
      questions.push(buildTrueFalseQuestion(input.points, index));
      continue;
    }

    questions.push(buildMultipleChoiceQuestion(input.points, index));
  }

  return questions;
}

export function calculateModuleQuestionCount(deck: ExtractedSlideDeck) {
  return Math.max(20, Math.min(45, Math.max(deck.slides.length * 2, Math.ceil(deck.slides.length * 1.5))));
}

export function calculateCourseQuestionCount(moduleDecks: ExtractedSlideDeck[]) {
  const slideCount = moduleDecks.reduce((sum, deck) => sum + deck.slides.length, 0);
  return Math.max(25, Math.min(60, Math.ceil(slideCount * 0.6)));
}

async function loadLatestModuleDeck(moduleId: string) {
  const asset = await prisma.lessonAsset.findFirst({
    where: {
      moduleId,
      status: "READY",
    },
    orderBy: {
      createdAt: "desc",
    },
    select: {
      extractedTextJson: true,
    },
  });

  return parseExtractedSlideDeck(asset?.extractedTextJson);
}

function buildPublishedExamInstructions(scopeTitle: string) {
  return [
    `Complete the ${scopeTitle} assessment carefully. Your answers are marked automatically and your result is recorded for EIE review.`,
    manualExamReviewNotice,
  ].join("\n\n");
}

export async function regeneratePublishedQuestionSetForExam(examId: string) {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: {
      module: true,
      course: {
        include: {
          modules: {
            where: {
              status: {
                not: "ARCHIVED",
              },
            },
            select: {
              id: true,
              title: true,
            },
            orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
          },
        },
      },
      questions: {
        select: {
          id: true,
        },
      },
    },
  });

  if (!exam) {
    throw new Error("Exam not found.");
  }

  let generatedQuestions: GeneratedQuestion[] = [];
  let generatedTitle = exam.title;
  let instructions = exam.instructions;

  if (exam.moduleId && exam.module) {
    const deck = await loadLatestModuleDeck(exam.moduleId);

    if (!deck) {
      throw new Error("This module does not have lesson content ready for exam generation yet.");
    }

    const points = buildKnowledgePointsFromDeck(deck, exam.module.title);
    generatedQuestions = buildQuestionSet({
      points,
      questionCount: calculateModuleQuestionCount(deck),
    });
    generatedTitle = `${exam.module.title} Module Assessment`;
    instructions = buildPublishedExamInstructions(exam.module.title);
  } else if (exam.courseId && exam.course) {
    const moduleDecks = (
      await Promise.all(
        exam.course.modules.map(async (moduleRecord) => ({
          moduleTitle: moduleRecord.title,
          deck: await loadLatestModuleDeck(moduleRecord.id),
        })),
      )
    ).filter((entry): entry is { moduleTitle: string; deck: ExtractedSlideDeck } => Boolean(entry.deck));

    if (!moduleDecks.length) {
      throw new Error("This course does not have module lesson content ready for exam generation yet.");
    }

    const points = moduleDecks.flatMap((entry) =>
      buildKnowledgePointsFromDeck(entry.deck, entry.moduleTitle),
    );
    generatedQuestions = buildQuestionSet({
      points,
      questionCount: calculateCourseQuestionCount(moduleDecks.map((entry) => entry.deck)),
    });
    generatedTitle = `${exam.course.title} Course Assessment`;
    instructions = buildPublishedExamInstructions(exam.course.title);
  } else {
    throw new Error("The exam must be linked to a course or module before it can be regenerated.");
  }

  const questionRows: Prisma.QuestionCreateManyInput[] = generatedQuestions.map((question) => ({
    examId: exam.id,
    type: question.type,
    text: question.text,
    optionsJson: question.optionsJson,
    correctAnswerJson: question.correctAnswerJson,
    explanation: question.explanation,
    sourceReference: question.sourceReference,
    difficulty: question.difficulty,
    status: question.status,
  }));

  await prisma.$transaction(async (tx) => {
    if (exam.questions.length) {
      await tx.question.updateMany({
        where: {
          examId: exam.id,
          status: {
            not: QuestionStatus.ARCHIVED,
          },
        },
        data: {
          status: QuestionStatus.ARCHIVED,
        },
      });
    }

    await tx.exam.update({
      where: { id: exam.id },
      data: {
        title: generatedTitle,
        instructions,
        status: "PUBLISHED",
      },
    });

    await tx.question.createMany({
      data: questionRows,
    });
  });

  return {
    examId: exam.id,
    questionCount: generatedQuestions.length,
    title: generatedTitle,
  };
}

export async function regeneratePublishedExamsForModule(moduleId: string) {
  const moduleExam = await ensureModuleExamForModule(moduleId);

  if (!moduleExam) {
    return [];
  }

  const results = [await regeneratePublishedQuestionSetForExam(moduleExam.id)];

  if (moduleExam.courseId) {
    const courseExam = await ensureCourseExamForCourse(moduleExam.courseId);

    if (courseExam) {
      results.push(await regeneratePublishedQuestionSetForExam(courseExam.id));
    }
  }

  return results;
}

export async function regeneratePublishedExamsForCourse(courseId: string) {
  const results: Array<{ examId: string; questionCount: number; title: string }> = [];
  const provisioned = await ensureCourseExamForCourse(courseId);

  if (provisioned) {
    results.push(await regeneratePublishedQuestionSetForExam(provisioned.id));
  }

  const modules = await prisma.module.findMany({
    where: {
      courseId,
      status: {
        not: "ARCHIVED",
      },
    },
    select: {
      id: true,
    },
  });

  for (const moduleRecord of modules) {
    const moduleExam = await ensureModuleExamForModule(moduleRecord.id);

    if (moduleExam) {
      results.push(await regeneratePublishedQuestionSetForExam(moduleExam.id));
    }
  }

  return results;
}

export async function syncPublishedExamContent() {
  const exams = await prisma.exam.findMany({
    where: {
      status: {
        not: "ARCHIVED",
      },
      OR: [
        {
          moduleId: null,
          course: {
            status: CourseStatus.PUBLISHED,
          },
        },
        {
          module: {
            status: ModuleStatus.PUBLISHED,
          },
        },
      ],
    },
    select: {
      id: true,
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  const summary: Array<
    | { examId: string; questionCount: number; title: string; status: "generated" }
    | { examId: string; questionCount: 0; title: string; status: "skipped"; reason: string }
  > = [];

  for (const exam of exams) {
    try {
      const regenerated = await regeneratePublishedQuestionSetForExam(exam.id);
      summary.push({
        ...regenerated,
        status: "generated",
      });
    } catch (error) {
      summary.push({
        examId: exam.id,
        questionCount: 0,
        title: "Unavailable",
        status: "skipped",
        reason: error instanceof Error ? error.message : "Question generation failed.",
      });
    }
  }

  return summary;
}
