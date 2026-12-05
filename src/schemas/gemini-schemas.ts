import { Type, type Schema } from "@google/genai";

export const PLANNER_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    isValidTopic: {
      type: Type.BOOLEAN,
      description:
        "True ONLY if the topic is meaningfully related to real estate, property markets, mortgages/KPR, urban planning, PropTech, or 99 Group operations.",
    },
    rejectionReason: {
      type: Type.STRING,
      nullable: true,
      description:
        "Polite 1-2 sentence explanation if isValidTopic is false; otherwise null.",
    },
    suggestedTopics: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Up to 3 relevant 99 Group property-industry topic suggestions when rejected (empty array if accepted).",
    },
    normalizedTopic: {
      type: Type.STRING,
      description: "Clean canonical title for the training topic.",
    },
    detectedRegion: {
      type: Type.STRING,
      enum: ["ID", "SG", "ID_SG"],
      description: "Target property market region.",
    },
    learningObjectives: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "3 to 4 concrete, measurable learning objectives (empty if rejected).",
    },
    searchQueries: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "2 to 4 concise Google Search queries targeting 2025-2026 ID/SG property data and regulations (empty if rejected).",
    },
    bloomDistribution: {
      type: Type.OBJECT,
      properties: {
        Recall: { type: Type.INTEGER },
        Application: { type: Type.INTEGER },
        Analysis: { type: Type.INTEGER },
      },
      required: ["Recall", "Application", "Analysis"],
    },
  },
  required: [
    "isValidTopic",
    "rejectionReason",
    "suggestedTopics",
    "normalizedTopic",
    "detectedRegion",
    "learningObjectives",
    "searchQueries",
    "bloomDistribution",
  ],
};

const QUIZ_QUESTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    id: { type: Type.STRING, description: "Question identifier such as Q1, Q2." },
    bloomLevel: {
      type: Type.STRING,
      enum: ["Recall", "Application", "Analysis"],
    },
    scenarioContext: {
      type: Type.STRING,
      nullable: true,
      description:
        "Brief realistic 99 Group / Rumah123 / 99.co / SRX workplace scenario for Application/Analysis items, or null for pure Recall.",
    },
    questionText: { type: Type.STRING },
    options: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING, enum: ["A", "B", "C", "D"] },
          text: { type: Type.STRING },
        },
        required: ["id", "text"],
      },
    },
    correctOptionId: { type: Type.STRING, enum: ["A", "B", "C", "D"] },
    explanation: {
      type: Type.STRING,
      description:
        "Clear rationale citing [S1], [S2] etc. explaining why the right option is accurate and why distractors fall short.",
    },
    workplaceRelevance: {
      type: Type.STRING,
      description: "How this directly impacts the selected 99 Group role.",
    },
    citedSourceIds: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "List of valid source IDs from the GroundingBundle (e.g., ['S1', 'S3']).",
    },
  },
  required: [
    "id",
    "bloomLevel",
    "scenarioContext",
    "questionText",
    "options",
    "correctOptionId",
    "explanation",
    "workplaceRelevance",
    "citedSourceIds",
  ],
};

export const QUIZ_DRAFT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    quizTitle: { type: Type.STRING },
    summary: { type: Type.STRING },
    questions: {
      type: Type.ARRAY,
      items: QUIZ_QUESTION_SCHEMA,
    },
  },
  required: ["quizTitle", "summary", "questions"],
};

export const TARGETED_PATCH_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    patchedQuestions: {
      type: Type.ARRAY,
      items: QUIZ_QUESTION_SCHEMA,
    },
  },
  required: ["patchedQuestions"],
};

export const CRITIC_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    overallScore: { type: Type.INTEGER },
    audits: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionId: { type: Type.STRING },
          scores: {
            type: Type.OBJECT,
            properties: {
              factualGrounding: { type: Type.INTEGER },
              distractorQuality: { type: Type.INTEGER },
              clarityUnambiguity: { type: Type.INTEGER },
              roleRelevance: { type: Type.INTEGER },
            },
            required: [
              "factualGrounding",
              "distractorQuality",
              "clarityUnambiguity",
              "roleRelevance",
            ],
          },
          totalScore: { type: Type.INTEGER },
          hasFactualConflict: { type: Type.BOOLEAN },
          passed: { type: Type.BOOLEAN },
          critique: { type: Type.STRING },
          revisionDirective: { type: Type.STRING, nullable: true },
        },
        required: [
          "questionId",
          "scores",
          "totalScore",
          "hasFactualConflict",
          "passed",
          "critique",
          "revisionDirective",
        ],
      },
    },
    summaryNotes: { type: Type.STRING },
  },
  required: ["overallScore", "audits", "summaryNotes"],
};
