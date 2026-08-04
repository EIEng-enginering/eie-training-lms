import { QuestionType } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  buildKnowledgePointsFromDeck,
  buildQuestionSet,
  calculateCourseQuestionCount,
  calculateModuleQuestionCount,
} from "./exam-generation";
import type { ExtractedSlideDeck } from "./pptx";

const sampleDeck: ExtractedSlideDeck = {
  slides: [
    {
      slideNumber: 1,
      title: "Hazard Identification",
      bulletPoints: ["Identify credible loss of containment events", "Capture assumptions clearly"],
      notes: [
        "Hazard identification is used early to understand what can go wrong and why it matters.",
        "The facilitator should capture assumptions and unresolved issues for later review.",
      ],
    },
    {
      slideNumber: 2,
      title: "Emergency Response",
      bulletPoints: ["Confirm alarm, muster, and communications arrangements"],
      notes: [
        "Emergency response planning should be linked to the major accident scenarios discussed in the module.",
      ],
    },
  ],
};

describe("exam generation helpers", () => {
  it("builds knowledge points from slide notes and bullets", () => {
    const points = buildKnowledgePointsFromDeck(sampleDeck, "Process Safety");

    expect(points.length).toBeGreaterThanOrEqual(4);
    expect(points.some((point) => point.sourceReference === "Slide 1: Hazard Identification")).toBe(true);
  });

  it("creates a mixed published question set with five options for multiple choice", () => {
    const points = buildKnowledgePointsFromDeck(sampleDeck, "Process Safety");
    const questions = buildQuestionSet({
      points,
      questionCount: 8,
    });

    expect(questions).toHaveLength(8);
    expect(questions.some((question) => question.type === QuestionType.TRUE_FALSE)).toBe(true);
    expect(
      questions.filter((question) => question.type === QuestionType.MULTIPLE_CHOICE).every((question) => question.optionsJson?.length === 5),
    ).toBe(true);
    expect(questions.every((question) => question.status === "PUBLISHED")).toBe(true);
  });

  it("keeps module exams at a minimum of twenty questions and course exams larger", () => {
    expect(calculateModuleQuestionCount(sampleDeck)).toBeGreaterThanOrEqual(20);
    expect(calculateCourseQuestionCount([sampleDeck, sampleDeck, sampleDeck])).toBeGreaterThanOrEqual(25);
  });
});
