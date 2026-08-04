import { Difficulty, QuestionType } from "@prisma/client";
import OpenAI from "openai";
import { z } from "zod";
import { parseExtractedSlideDeck } from "./pptx";
import { prisma } from "./prisma";

const generatedExamSchema = z.object({
  examTitle: z.string(),
  questions: z.array(
    z.object({
      questionText: z.string(),
      questionType: z.enum(["multiple_choice", "true_false"]),
      options: z.array(z.string()).default([]),
      correctAnswer: z.array(z.string()).min(1),
      explanation: z.string(),
      sourceReference: z.string().optional().default("Module material"),
      difficulty: z.enum(["FOUNDATION", "INTERMEDIATE", "ADVANCED"]),
    }),
  ),
});

type GeneratedExamPayload = z.infer<typeof generatedExamSchema>;

function getOpenAIClient() {
  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    return null;
  }

  return new OpenAI({ apiKey });
}

function buildFallbackExam(input: {
  moduleTitle: string;
  questionCount: number;
  difficulty: Difficulty;
  questionMix: "mixed" | "multiple_choice" | "true_false";
}): GeneratedExamPayload {
  const questions = Array.from({ length: input.questionCount }, (_, index) => {
    const questionType: "multiple_choice" | "true_false" =
      input.questionMix === "multiple_choice"
        ? "multiple_choice"
        : input.questionMix === "true_false"
          ? "true_false"
          : index % 2 === 0
            ? "multiple_choice"
            : "true_false";

    if (questionType === "true_false") {
      return {
        questionText: `${input.moduleTitle}: True or false statement ${index + 1}`,
        questionType,
        options: ["True", "False"],
        correctAnswer: ["False"],
        explanation: "Replace this fallback question with reviewed content before publishing.",
        sourceReference: `Draft source ${index + 1}`,
        difficulty: input.difficulty as GeneratedExamPayload["questions"][number]["difficulty"],
      };
    }

    return {
      questionText: `${input.moduleTitle}: Which statement best reflects the reviewed training content?`,
      questionType,
      options: [
        "Placeholder answer A",
        "Placeholder answer B",
        "Placeholder answer C",
        "Placeholder answer D",
      ],
      correctAnswer: ["Placeholder answer B"],
      explanation: "Replace this fallback question with reviewed content before publishing.",
      sourceReference: `Draft source ${index + 1}`,
      difficulty: input.difficulty as GeneratedExamPayload["questions"][number]["difficulty"],
    };
  });

  return {
    examTitle: `${input.moduleTitle} Draft Assessment`,
    questions,
  };
}

export async function generateExamFromModule(input: {
  moduleId: string;
  questionCount: number;
  questionMix: "mixed" | "multiple_choice" | "true_false";
  difficulty: Difficulty;
  passMark: number;
  actorUserId: string;
}) {
  const moduleRecord = await prisma.module.findUnique({
    where: { id: input.moduleId },
    include: {
      lessonAssets: {
        orderBy: {
          createdAt: "desc",
        },
      },
    },
  });

  if (!moduleRecord) {
    throw new Error("Module not found.");
  }

  const asset = moduleRecord.lessonAssets[0];
  const extractedDeck = parseExtractedSlideDeck(asset?.extractedTextJson);
  const textContent = JSON.stringify(
    extractedDeck
      ? {
          slides: extractedDeck.slides.map((slide) => ({
            slideNumber: slide.slideNumber,
            title: slide.title,
            bulletPoints: slide.bulletPoints,
            notes: slide.notes,
          })),
        }
      : { module: moduleRecord.description },
  );
  const client = getOpenAIClient();
  let payload: GeneratedExamPayload;

  if (!client) {
    payload = buildFallbackExam({
      moduleTitle: moduleRecord.title,
      questionCount: input.questionCount,
      difficulty: input.difficulty,
      questionMix: input.questionMix,
    });
  } else {
    const response = await client.responses.create({
      model: "gpt-4.1-mini",
      input: [
        {
          role: "system",
          content:
            "You generate process safety training exam drafts. Return JSON only and keep every question factual, auditable, and suitable for expert review.",
        },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: `Create ${input.questionCount} draft questions for the module "${moduleRecord.title}".

Requirements:
- Question mix: ${input.questionMix}
- Difficulty: ${input.difficulty}
- Use only multiple choice or true/false
- Include clear explanations
- Include source references where possible
- Keep questions ready for human trainer review

Module material:
${textContent}`,
            },
          ],
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "eie_training_exam_generation",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["examTitle", "questions"],
            properties: {
              examTitle: { type: "string" },
              questions: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: [
                    "questionText",
                    "questionType",
                    "options",
                    "correctAnswer",
                    "explanation",
                    "sourceReference",
                    "difficulty",
                  ],
                  properties: {
                    questionText: { type: "string" },
                    questionType: {
                      type: "string",
                      enum: ["multiple_choice", "true_false"],
                    },
                    options: {
                      type: "array",
                      items: { type: "string" },
                    },
                    correctAnswer: {
                      type: "array",
                      items: { type: "string" },
                    },
                    explanation: { type: "string" },
                    sourceReference: { type: "string" },
                    difficulty: {
                      type: "string",
                      enum: ["FOUNDATION", "INTERMEDIATE", "ADVANCED"],
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    payload = generatedExamSchema.parse(JSON.parse(response.output_text));
  }

  const exam = await prisma.exam.create({
    data: {
      moduleId: moduleRecord.id,
      courseId: moduleRecord.courseId,
      title: payload.examTitle,
      instructions:
        "Review all AI-generated questions before publishing. AI-generated exams remain draft content until an administrator approves them.",
      passMark: input.passMark,
      status: "DRAFT",
      questions: {
        create: payload.questions.map((question) => ({
          type:
            question.questionType === "multiple_choice"
              ? QuestionType.MULTIPLE_CHOICE
              : QuestionType.TRUE_FALSE,
          text: question.questionText,
          optionsJson: question.options,
          correctAnswerJson: question.correctAnswer,
          explanation: question.explanation,
          sourceReference: question.sourceReference,
          difficulty: question.difficulty as Difficulty,
          status: "DRAFT",
        })),
      },
    },
    include: {
      questions: true,
    },
  });

  await prisma.auditLog.create({
    data: {
      actorUserId: input.actorUserId,
      action: "exam.ai_generated",
      entityType: "Exam",
      entityId: exam.id,
      metadata: {
        moduleId: moduleRecord.id,
        questionCount: input.questionCount,
        usedOpenAI: Boolean(client),
      },
    },
  });

  return exam;
}
