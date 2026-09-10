import {
  Difficulty,
  ExamStatus,
  QuestionStatus,
  QuestionType,
  type Prisma,
} from "@prisma/client";
import { buildDefaultExamInstructions } from "../src/lib/exam-provisioning";
import { prisma } from "../src/lib/prisma";

const courseSlug = "introduction-to-process-safety";
const examVersion = "Process Safety Topic Exam v2";
const passMark = 70;
const timeLimitMinutes = 30;

type ExamQuestion = {
  type: QuestionType;
  text: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  difficulty: Difficulty;
};

const questions: ExamQuestion[] = [
  {
    type: QuestionType.MULTIPLE_CHOICE,
    text: "A refinery reports excellent hand-injury performance, but it has repeated high-level alarms on a hydrocarbon separator. What should a process-safety review conclude?",
    options: [
      "Good personal-safety performance does not prove that major accident hazards are controlled; the alarm pattern should be investigated.",
      "The alarm pattern can be ignored because injury rates are low.",
      "The issue is only personal safety because operators are involved.",
      "The separator is safe if no one has been hurt yet.",
    ],
    correctAnswer:
      "Good personal-safety performance does not prove that major accident hazards are controlled; the alarm pattern should be investigated.",
    explanation:
      "The course distinguishes personal safety from process safety. Repeated abnormal alarms can be weak signals of degraded control of a major accident hazard.",
    difficulty: Difficulty.FOUNDATION,
  },
  {
    type: QuestionType.MULTIPLE_CHOICE,
    text: "During a gas-plant exercise, learners identify high-pressure gas, a failed valve, loss of containment, ignition, and personnel exposure. Which topic are they applying?",
    options: [
      "Major accident event-chain thinking from hazard source through causes, loss of control, event, and consequence.",
      "Office ergonomic assessment.",
      "A final legal approval process.",
      "Only personal protective equipment selection.",
    ],
    correctAnswer:
      "Major accident event-chain thinking from hazard source through causes, loss of control, event, and consequence.",
    explanation:
      "A process-safety scenario should connect hazardous material or energy to credible causes, loss of control, hazardous event, barriers, escalation, and consequences.",
    difficulty: Difficulty.FOUNDATION,
  },
  {
    type: QuestionType.TRUE_FALSE,
    text: "True or false: A hydrocarbon leak that could form a flammable vapour cloud is a process-safety concern even if no injury has occurred.",
    options: ["True", "False"],
    correctAnswer: "True",
    explanation:
      "Process safety is concerned with major accident potential. Lack of injury does not remove the need to understand and control the scenario.",
    difficulty: Difficulty.FOUNDATION,
  },
  {
    type: QuestionType.MULTIPLE_CHOICE,
    text: "A tank overfill scenario includes a high-high level shutdown that stops feed before overflow. How should this control normally be classified?",
    options: [
      "A prevention barrier, because it acts before loss of containment.",
      "A mitigation barrier, because it only acts after a fire.",
      "A recovery action, because it is used after the incident report.",
      "Not a barrier, because instruments cannot be barriers.",
    ],
    correctAnswer: "A prevention barrier, because it acts before loss of containment.",
    explanation:
      "Prevention barriers reduce the likelihood of the top event or loss of control. Mitigation barriers reduce escalation or consequence after the event begins.",
    difficulty: Difficulty.FOUNDATION,
  },
  {
    type: QuestionType.MULTIPLE_CHOICE,
    text: "A hydrocarbon release has occurred. Fire and gas detection initiates shutdown, isolation, and deluge. What is the best description of these controls?",
    options: [
      "Mitigation controls that reduce escalation and consequence after detection of the event.",
      "Administrative filing controls only.",
      "Personal safety controls with no process-safety relevance.",
      "Final approval evidence for accepting the risk.",
    ],
    correctAnswer:
      "Mitigation controls that reduce escalation and consequence after detection of the event.",
    explanation:
      "Detection, shutdown, isolation, blowdown, deluge, emergency response, and evacuation can mitigate the consequences of a release or fire.",
    difficulty: Difficulty.INTERMEDIATE,
  },
  {
    type: QuestionType.TRUE_FALSE,
    text: "True or false: A barrier is reliable simply because it appears on a drawing.",
    options: ["True", "False"],
    correctAnswer: "False",
    explanation:
      "A barrier claim needs evidence of function, condition, availability, performance, ownership, testing, maintenance, and limitations.",
    difficulty: Difficulty.FOUNDATION,
  },
  {
    type: QuestionType.MULTIPLE_CHOICE,
    text: "In a workshop, a team says a relief valve protects a vessel from overpressure. What is the best follow-up question?",
    options: [
      "What evidence shows the relief valve is correctly sized, maintained, available, and routed to a safe location?",
      "Who signed the attendance sheet?",
      "Can the relief valve be ignored because it has never lifted?",
      "Can we remove the overpressure scenario from the record?",
    ],
    correctAnswer:
      "What evidence shows the relief valve is correctly sized, maintained, available, and routed to a safe location?",
    explanation:
      "The course teaches learners to challenge barrier claims using evidence, assumptions, dependencies, and escalation questions.",
    difficulty: Difficulty.INTERMEDIATE,
  },
  {
    type: QuestionType.MULTIPLE_CHOICE,
    text: "A petrochemical plant has a gas detector bypassed for maintenance. Which evidence is most relevant to the process-safety discussion?",
    options: [
      "Bypass approval, duration, compensating measures, affected scenarios, and restoration status.",
      "The detector paint colour.",
      "The contractor lunch roster.",
      "The number of office first-aid kits.",
    ],
    correctAnswer:
      "Bypass approval, duration, compensating measures, affected scenarios, and restoration status.",
    explanation:
      "Impairments, bypasses, overrides, defects, and overdue tests can weaken safeguards and should be linked to the affected scenarios.",
    difficulty: Difficulty.INTERMEDIATE,
  },
  {
    type: QuestionType.TRUE_FALSE,
    text: "True or false: Near misses, alarms, overrides, small leaks, and abnormal operations can be useful process-safety evidence.",
    options: ["True", "False"],
    correctAnswer: "True",
    explanation:
      "Weak signals can reveal degraded barriers or emerging loss-of-control pathways before a major accident occurs.",
    difficulty: Difficulty.FOUNDATION,
  },
  {
    type: QuestionType.MULTIPLE_CHOICE,
    text: "A learner cannot confirm whether an emergency shutdown valve will close quickly enough for the scenario. What should they do?",
    options: [
      "Record the uncertainty and escalate for competent review before relying on the valve as a safeguard.",
      "Assume it works because it has an equipment tag.",
      "Ignore the timing because this is only a training course.",
      "Replace the scenario with a simpler one.",
    ],
    correctAnswer:
      "Record the uncertainty and escalate for competent review before relying on the valve as a safeguard.",
    explanation:
      "Recognising evidence gaps and escalating uncertainty is a core guided-participation skill in the course.",
    difficulty: Difficulty.INTERMEDIATE,
  },
  {
    type: QuestionType.MULTIPLE_CHOICE,
    text: "Which question best tests whether a consequence has been considered properly in a toxic release scenario?",
    options: [
      "Who or what could be exposed, by which pathway, for how long, and what controls interrupt that pathway?",
      "Was the slide title remembered correctly?",
      "Has every person completed an induction form?",
      "Can the scenario be marked complete without receptors?",
    ],
    correctAnswer:
      "Who or what could be exposed, by which pathway, for how long, and what controls interrupt that pathway?",
    explanation:
      "Consequence thinking needs receptors, exposure pathways, duration, escalation, and controls, not only identification of the hazardous material.",
    difficulty: Difficulty.INTERMEDIATE,
  },
  {
    type: QuestionType.MULTIPLE_CHOICE,
    text: "In a process-safety review, the team identifies a safeguard but no owner, no testing frequency, and no performance expectation. What is the best conclusion?",
    options: [
      "The safeguard claim is incomplete and should not be relied on without further definition and evidence.",
      "The safeguard is automatically acceptable.",
      "The scenario should be deleted.",
      "The missing information only matters after an accident.",
    ],
    correctAnswer:
      "The safeguard claim is incomplete and should not be relied on without further definition and evidence.",
    explanation:
      "A credible safeguard claim needs defined function, performance, ownership, assurance activities, and evidence that it works when required.",
    difficulty: Difficulty.INTERMEDIATE,
  },
  {
    type: QuestionType.TRUE_FALSE,
    text: "True or false: A single procedural control is always enough for a severe major-accident scenario.",
    options: ["True", "False"],
    correctAnswer: "False",
    explanation:
      "Barrier adequacy depends on severity, likelihood, independence, reliability, human factors, degradation, and the required risk reduction.",
    difficulty: Difficulty.INTERMEDIATE,
  },
  {
    type: QuestionType.MULTIPLE_CHOICE,
    text: "A team reviews a pump seal leak scenario and asks whether nearby hot surfaces could ignite the release. Which taught topic does this best demonstrate?",
    options: [
      "Escalation pathway thinking.",
      "Certificate administration.",
      "Pricing strategy.",
      "Personal fitness assessment only.",
    ],
    correctAnswer: "Escalation pathway thinking.",
    explanation:
      "Escalation thinking asks how a loss of containment can develop into a more serious event through ignition, exposure, impaired controls, or adjacent hazards.",
    difficulty: Difficulty.FOUNDATION,
  },
  {
    type: QuestionType.MULTIPLE_CHOICE,
    text: "Which set of records would best support confidence that a safety-critical pump trip remains available?",
    options: [
      "Proof-test, maintenance, impairment, bypass, alarm, and defect records.",
      "Only a project organisation chart.",
      "Only a generic training certificate.",
      "Only a drawing issued many years ago.",
    ],
    correctAnswer: "Proof-test, maintenance, impairment, bypass, alarm, and defect records.",
    explanation:
      "Current assurance evidence is needed to judge whether a safety-critical function is available and dependable.",
    difficulty: Difficulty.INTERMEDIATE,
  },
  {
    type: QuestionType.TRUE_FALSE,
    text: "True or false: Assumptions should be made explicit because they affect whether a process-safety conclusion can be relied on.",
    options: ["True", "False"],
    correctAnswer: "True",
    explanation:
      "Assumptions affect scenario credibility, barrier performance, consequence estimates, uncertainty, and escalation decisions.",
    difficulty: Difficulty.INTERMEDIATE,
  },
  {
    type: QuestionType.MULTIPLE_CHOICE,
    text: "At the end of a beginner scenario exercise, what output is most appropriate?",
    options: [
      "A clear scenario summary with safeguards, evidence gaps, assumptions, and escalation questions.",
      "Final legal acceptance of major accident risk.",
      "Approval to restart the facility.",
      "A quantitative risk model with no specialist input.",
    ],
    correctAnswer:
      "A clear scenario summary with safeguards, evidence gaps, assumptions, and escalation questions.",
    explanation:
      "At awareness level, learners contribute structured observations and questions for competent review rather than making final approval decisions.",
    difficulty: Difficulty.FOUNDATION,
  },
  {
    type: QuestionType.MULTIPLE_CHOICE,
    text: "A learner asks whether a missing maintenance record means the plant is unsafe. What is the best course-aligned answer?",
    options: [
      "The missing record is an evidence gap; record it, state the uncertainty, and identify who must verify the barrier condition.",
      "The plant is definitely safe.",
      "The plant is definitely unsafe and must be shut down by the learner.",
      "The missing record is irrelevant.",
    ],
    correctAnswer:
      "The missing record is an evidence gap; record it, state the uncertainty, and identify who must verify the barrier condition.",
    explanation:
      "The course teaches careful escalation language: identify gaps and uncertainty without exceeding the learner's authority.",
    difficulty: Difficulty.INTERMEDIATE,
  },
  {
    type: QuestionType.TRUE_FALSE,
    text: "True or false: This introductory course qualifies a learner to approve safety cases, accept major accident risk, or authorise startup.",
    options: ["True", "False"],
    correctAnswer: "False",
    explanation:
      "The training boundary is awareness and guided participation. Formal approval and risk acceptance require competent authorised personnel.",
    difficulty: Difficulty.FOUNDATION,
  },
  {
    type: QuestionType.MULTIPLE_CHOICE,
    text: "Which statement best reflects the purpose of the course training boundary?",
    options: [
      "It clarifies what learners can recognise, question, document, and escalate, and what remains outside their authority.",
      "It stops learners from contributing to process-safety conversations.",
      "It replaces company procedures and legal duties.",
      "It proves all risks are already acceptable.",
    ],
    correctAnswer:
      "It clarifies what learners can recognise, question, document, and escalate, and what remains outside their authority.",
    explanation:
      "The boundary lets learners participate constructively while avoiding implied specialist design, operational, legal, or risk-acceptance authority.",
    difficulty: Difficulty.FOUNDATION,
  },
];

function sourceReferenceFor(index: number) {
  return `${examVersion} Q${String(index + 1).padStart(2, "0")}`;
}

function questionData(examId: string, question: ExamQuestion, index: number): Prisma.QuestionCreateInput {
  return {
    exam: {
      connect: {
        id: examId,
      },
    },
    type: question.type,
    text: question.text,
    optionsJson: question.options,
    correctAnswerJson: [question.correctAnswer],
    explanation: question.explanation,
    sourceReference: sourceReferenceFor(index),
    difficulty: question.difficulty,
    status: QuestionStatus.PUBLISHED,
  };
}

async function publishQuestionSet(examId: string) {
  const sourceReferences = questions.map((_, index) => sourceReferenceFor(index));

  await prisma.question.updateMany({
    where: {
      examId,
      sourceReference: {
        notIn: sourceReferences,
      },
    },
    data: {
      status: QuestionStatus.ARCHIVED,
    },
  });

  for (const [index, question] of questions.entries()) {
    const sourceReference = sourceReferences[index];
    const existing = await prisma.question.findFirst({
      where: {
        examId,
        sourceReference,
      },
      select: {
        id: true,
      },
    });

    if (existing) {
      await prisma.question.update({
        where: { id: existing.id },
        data: {
          type: question.type,
          text: question.text,
          optionsJson: question.options,
          correctAnswerJson: [question.correctAnswer],
          explanation: question.explanation,
          difficulty: question.difficulty,
          status: QuestionStatus.PUBLISHED,
        },
      });
      continue;
    }

    await prisma.question.create({
      data: questionData(examId, question, index),
    });
  }
}

async function main() {
  const course = await prisma.course.findUnique({
    where: { slug: courseSlug },
    select: {
      id: true,
      title: true,
      modules: {
        select: {
          id: true,
          title: true,
          slug: true,
        },
        orderBy: {
          sortOrder: "asc",
        },
      },
    },
  });

  if (!course) {
    throw new Error(`No course found for slug "${courseSlug}".`);
  }

  const moduleRecord = course.modules.find((moduleItem) => moduleItem.slug === courseSlug) ?? course.modules[0];

  if (!moduleRecord) {
    throw new Error(`No module found for course "${course.title}".`);
  }

  const [courseExam, moduleExam] = await prisma.$transaction(async (tx) => {
    const existingCourseExam = await tx.exam.findFirst({
      where: { courseId: course.id, moduleId: null },
      orderBy: { createdAt: "asc" },
    });
    const savedCourseExam = existingCourseExam
      ? await tx.exam.update({
          where: { id: existingCourseExam.id },
          data: {
            title: `${course.title} Course Assessment`,
            instructions: buildDefaultExamInstructions(course.title),
            passMark,
            timeLimitMinutes,
            retakeLimit: null,
            randomizeQuestionOrder: true,
            randomizeAnswerOrder: false,
            status: ExamStatus.PUBLISHED,
          },
        })
      : await tx.exam.create({
          data: {
            courseId: course.id,
            title: `${course.title} Course Assessment`,
            instructions: buildDefaultExamInstructions(course.title),
            passMark,
            timeLimitMinutes,
            retakeLimit: null,
            randomizeQuestionOrder: true,
            randomizeAnswerOrder: false,
            status: ExamStatus.PUBLISHED,
          },
        });

    const existingModuleExam = await tx.exam.findFirst({
      where: { moduleId: moduleRecord.id },
      orderBy: { createdAt: "asc" },
    });
    const savedModuleExam = existingModuleExam
      ? await tx.exam.update({
          where: { id: existingModuleExam.id },
          data: {
            courseId: course.id,
            title: `${moduleRecord.title} Module Assessment`,
            instructions: buildDefaultExamInstructions(moduleRecord.title),
            passMark,
            timeLimitMinutes,
            retakeLimit: null,
            randomizeQuestionOrder: true,
            randomizeAnswerOrder: false,
            status: ExamStatus.PUBLISHED,
          },
        })
      : await tx.exam.create({
          data: {
            courseId: course.id,
            moduleId: moduleRecord.id,
            title: `${moduleRecord.title} Module Assessment`,
            instructions: buildDefaultExamInstructions(moduleRecord.title),
            passMark,
            timeLimitMinutes,
            retakeLimit: null,
            randomizeQuestionOrder: true,
            randomizeAnswerOrder: false,
            status: ExamStatus.PUBLISHED,
          },
        });

    return [savedCourseExam, savedModuleExam];
  });

  await publishQuestionSet(courseExam.id);
  await publishQuestionSet(moduleExam.id);

  const summary = await prisma.exam.findMany({
    where: {
      id: {
        in: [courseExam.id, moduleExam.id],
      },
    },
    select: {
      id: true,
      title: true,
      status: true,
      passMark: true,
      timeLimitMinutes: true,
      questions: {
        where: {
          status: QuestionStatus.PUBLISHED,
        },
        select: {
          id: true,
        },
      },
    },
    orderBy: {
      moduleId: "asc",
    },
  });

  console.log(
    JSON.stringify(
      {
        course: course.title,
        module: moduleRecord.title,
        examVersion,
        questionStyle: "Topic-based practical scenarios",
        questionCount: questions.length,
        passMark,
        timeLimitMinutes,
        exams: summary.map((exam) => ({
          id: exam.id,
          title: exam.title,
          status: exam.status,
          passMark: exam.passMark,
          timeLimitMinutes: exam.timeLimitMinutes,
          publishedQuestions: exam.questions.length,
        })),
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
