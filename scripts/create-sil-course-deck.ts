import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { extractSlidesFromPptx } from "../src/lib/pptx";

const execFileAsync = promisify(execFile);

type SlideModel = {
  layout: "Title Slide" | "Title and Content";
  title: string;
  subtitle?: string;
  bullets?: string[];
  notes: string;
};

const SOURCE_PATH =
  "C:\\Users\\marti\\OneDrive - Enhance Integration Engineering\\Company\\004 Training\\T-26-20 SIL Basis\\T-26-20 SIL-and-Safety-Instrumented-Systems basis Rev A.pptx";
const OUTPUT_PATH =
  "C:\\Users\\marti\\OneDrive - Enhance Integration Engineering\\Company\\004 Training\\T-26-20 SIL Basis\\T-26-20 SIL and Safety Instrumented Systems for Non-Specialists Generated Rev A.pptx";
const COURSE_TITLE = "SIL and Safety Instrumented Systems for Non-Specialists";
const COURSE_SUBTITLE =
  "A practical 2-hour online course for managers, engineers, operations, and HSE personnel who need to understand SIS and SIL without becoming functional-safety engineers";
const COURSE_TAGLINE = "Challenge the assumptions before you trust the SIL.";

function normaliseWhitespace(input: string) {
  return input.replace(/\s+/gu, " ").trim();
}

function sanitiseVisibleLine(input: string) {
  return normaliseWhitespace(
    input
      .replace(/[“”]/gu, '"')
      .replace(/[‘’]/gu, "'")
      .replace(/\s*[.;:]\s*$/gu, "")
      .replace(/^[-•]\s*/gu, ""),
  );
}

function splitIntoSentenceBullets(noteText: string) {
  const parts = noteText
    .split(/(?<=[.!?])\s+/u)
    .map((part) => sanitiseVisibleLine(part))
    .filter(Boolean);

  if (parts.length >= 2) {
    return parts.slice(0, 5);
  }

  return noteText
    .split(/[,;]\s+/u)
    .map((part) => sanitiseVisibleLine(part))
    .filter(Boolean)
    .slice(0, 5);
}

function noteTextForSlide(notes: string[]) {
  return notes.map((note) => normaliseWhitespace(note)).filter(Boolean).join("\n\n");
}

const overrideBullets = new Map<string, string[]>([
  [
    "Course Positioning",
    [
      "Practical SIS and SIL literacy course.",
      "For people who attend, support, review, approve, operate, maintain, or challenge SIS-related decisions.",
      "Not designed to make learners functional-safety engineers, SIS designers, or SIL verifiers in two hours.",
    ],
  ],
  [
    "Course Promise",
    [
      "Understand what an SIS is and what a SIF must do.",
      "Interpret SIL in plain language without heavy maths.",
      "Challenge weak assumptions about independence, proof testing, maintenance, and bypass control.",
      "Ask better questions during design, operation, modification, audit, incident review, and safety-case review.",
    ],
  ],
  [
    "Who This Course Is For",
    [
      "Managers and supervisors: plant, production, operations, and shift leadership.",
      "Engineering and delivery: process, project, operations, and commissioning teams.",
      "HSE and process safety: advisers, coordinators, safety-case authors, and reviewers.",
      "EC&I, maintenance, reliability, and asset integrity personnel.",
      "Contractors and technical authorities involved in design, modifications, or review work.",
    ],
  ],
  [
    "What This Course Will and Will Not Cover",
    [
      "Will teach practical SIS and SIL literacy for non-specialists.",
      "Will cover SIF definition, SIL meaning, proof testing, bypass control, lifecycle assurance, and safety-case relevance.",
      "Will not turn learners into functional-safety engineers in two hours.",
      "Will not teach detailed SIL calculation methods.",
      "Will not replace a full SIS design, verification, validation, or site-specific functional safety course.",
    ],
  ],
  [
    "Overall Learning Outcomes",
    [
      "Explain what a Safety Instrumented System is and what problem it solves.",
      "Describe what a Safety Instrumented Function must detect, decide, and do.",
      "Explain SIL in plain language as a risk-reduction requirement or claim.",
      "Recognise where SIS fits with HAZOP, LOPA, alarms, trips, interlocks, and safety-case claims.",
      "Identify the evidence needed to trust independence, proof testing, maintenance, and bypass control.",
      "Challenge weak SIS assumptions during design, operation, maintenance, change, and review.",
    ],
  ],
  [
    "Case Study Preview",
    [
      "System: flammable solvent transfer from a storage tank to a process day tank.",
      "Scenario: the day tank reaches high-high level during transfer.",
      "Proposed safety function: detect high-high level, decide through safety logic, and stop or isolate transfer.",
      "Consequence of concern: overfill, flammable release, vapour generation, possible ignition, and emergency response.",
      "The same case study is used throughout the course to test whether the SIS claim is really credible.",
    ],
  ],
  [
    "Course Tagline",
    [
      COURSE_TAGLINE,
      "Start with the function, the scenario, and the evidence.",
      "Do not let a SIL number replace disciplined challenge.",
    ],
  ],
  [
    "Opening Poll",
    [
      "What should a good non-specialist ask when a safety trip is claimed as protection?",
      "A. What SIL number is written on the report?",
      "B. What exactly must the safety function detect, decide, and do?",
      "C. Who bought the equipment?",
      "D. Can we just add another alarm?",
    ],
  ],
  [
    "Poll Debrief",
    [
      "Correct answer: B.",
      "Start with what the safety function must detect, decide, and do.",
      "That question leads directly into definition, independence, proof testing, maintenance, and evidence.",
    ],
  ],
  [
    "Workbook Task: A Safety Function You Have Seen Credited",
    [
      "Write down one safety function you have seen credited on site or in a study.",
      "What hazard scenario was it meant to protect against?",
      "What did it need to detect, decide, and do?",
      "What evidence made people trust that claim?",
    ],
  ],
  [
    "Activity: SIS, Alarm, Interlock, or Control Function",
    [
      "Read each example carefully.",
      "Decide whether it is a SIS, an alarm response, an interlock, or ordinary control.",
      "Explain what the function detects, decides, and does.",
      "Be ready to say why the label matters for the risk claim.",
    ],
  ],
  [
    "Activity Debrief: What Makes It a SIS?",
    [
      "A true SIS exists to bring the process to a safe state when specified hazardous conditions occur.",
      "It is not the same as routine control or ordinary alarm response.",
      "The function, the hazardous scenario, and the response must be clear enough to challenge.",
    ],
  ],
  [
    "Activity: Improve the Weak SIF Description",
    [
      "Weak wording: The tank has a high-level trip.",
      "Rewrite it so the SIF clearly defines what it detects, what logic decides, and what final action makes the process safe.",
      "Be specific about the hazardous scenario and the safe state.",
    ],
  ],
  [
    "Model Answer: Improved SIF Description",
    [
      "On high-high level in the process day tank, an independent level switch sends a signal to the safety logic solver.",
      "The safety logic solver stops the solvent transfer pump and closes the inlet shutdown valve.",
      "The safe state is no further transfer to the day tank during the overfill scenario.",
    ],
  ],
  [
    "Activity: Challenge the SIL Statement",
    [
      "Statement: The system is SIL 2, so the risk is controlled.",
      "What function is being discussed?",
      "What hazardous scenario does it protect against?",
      "Is SIL 2 the target requirement or the achieved claim?",
      "What evidence would you need before trusting the statement?",
    ],
  ],
  [
    "Activity Debrief: What Evidence Would You Need?",
    [
      "Define the SIF and the hazardous scenario clearly.",
      "Check the claimed independence and the actual architecture.",
      "Review proof-test, maintenance, and bypass-control evidence.",
      "Ask whether the claimed risk reduction still matches the installed and operating plant.",
    ],
  ],
  [
    "Activity: Which Scenario May Need SIS/SIL Review?",
    [
      "Look for scenarios where ordinary control or alarm response may not reduce risk far enough.",
      "Ask whether the consequence is significant enough to require a defined safety function.",
      "Challenge whether a SIF, another IPL, or a deeper risk review may be needed.",
    ],
  ],
  [
    "Activity: Can We Trust This SIS Claim?",
    [
      "Check whether the function is clear enough to challenge.",
      "Test independence from the initiating cause and from other claimed protection layers.",
      "Ask what proof-test, maintenance, bypass, and final-element evidence supports the claim.",
      "Be ready to say what is still assumed rather than proven.",
    ],
  ],
  [
    "Activity: Review a Bypassed Trip Scenario",
    [
      "Scenario: the high-high level trip on a solvent day tank is inhibited for troubleshooting while transfers continue under manual monitoring.",
      "What safety function is unavailable and what scenario does it protect against?",
      "What compensating measures might be needed before work continues?",
      "Who must approve the bypass, and what expiry and restoration evidence are required?",
    ],
  ],
  [
    "Activity: Find the Lifecycle Gaps",
    [
      "Read the scenario and identify where lifecycle assurance is weak.",
      "Check definition, design, verification, proof testing, maintenance, MOC, and documentation.",
      "Be ready to explain which gap most weakens the SIS claim and why.",
    ],
  ],
  [
    "Case Study Overview",
    [
      "System: flammable solvent transfer from storage tank to process day tank.",
      "Scenario: transfer continues after the day tank reaches high-high level.",
      "Proposed safety function: high-high level trip stops the transfer pump and isolates flow.",
      "Consequence of concern: overfill, flammable release, vapour generation, ignition potential, and emergency response.",
    ],
  ],
  [
    "System Description, Hazard Scenario, and Proposed Safety Function",
    [
      "System description: storage tank, transfer pump, process day tank, level indication, trip logic, and final shutdown action.",
      "Hazard scenario: day tank overfill during solvent transfer.",
      "Proposed safety function: detect high-high level, decide through safety logic, and stop or isolate transfer.",
      "Focus: is the claimed SIF defined clearly enough to trust?",
    ],
  ],
  [
    "Required SIS/SIL Review Questions",
    [
      "What exactly must the safety function detect, decide, and do?",
      "What is the safe state and how quickly must it be achieved?",
      "Is the function independent enough from the initiating cause and other claimed IPLs?",
      "What proof-test, bypass, maintenance, and lifecycle evidence supports the claim?",
    ],
  ],
  [
    "Identify the SIF: Detect, Decide, Act",
    [
      "Detect: what independent sensor or switch recognises the hazardous condition?",
      "Decide: what logic determines that the SIF must act?",
      "Act: what final element stops or isolates the transfer?",
      "State the whole function in one clear sentence.",
    ],
  ],
  [
    "Identify Safe State and Boundary",
    [
      "Define the safe state for the solvent transfer scenario.",
      "Set the functional boundary: what equipment, logic, and actions are part of the SIF?",
      "Challenge anything vague, assumed, or left outside the definition.",
    ],
  ],
  [
    "Identify Assumptions and Evidence",
    [
      "List the assumptions behind the claimed SIF performance.",
      "Ask what evidence supports independence, availability, testing, maintenance, and response time.",
      "Separate proven evidence from unsupported confidence.",
    ],
  ],
  [
    "Identify Bypass, Proof-Test, and Maintenance Concerns",
    [
      "What happens if the SIF is bypassed, inhibited, or under maintenance?",
      "What proof-test evidence is needed before trusting the claim?",
      "What overdue test, maintenance, or final-element issue could weaken the function?",
    ],
  ],
  [
    "Identify Who Must Review",
    [
      "Process engineering should confirm the hazardous scenario and safe state.",
      "EC&I and maintenance should challenge sensors, logic, final elements, and testing evidence.",
      "Operations, HSE, and management should challenge bypass control, availability, and lifecycle assurance.",
    ],
  ],
  [
    "Possible Recommendations",
    [
      "Clarify the SIF definition and safe state.",
      "Confirm independence and common-cause assumptions.",
      "Strengthen proof-test, bypass, maintenance, and closeout evidence.",
      "Escalate to deeper SIS, SIL, LOPA, MOC, or safety-case review where needed.",
    ],
  ],
  [
    "PSSR and Closeout Evidence",
    [
      "Check that the installed function matches the approved intent.",
      "Confirm proof-test, validation, bypass, and restoration evidence before startup.",
      "Make sure the change closes with documented ownership and closeout evidence.",
    ],
  ],
  [
    "Self-Score Your SIS/SIL Review",
    [
      "Did you define the SIF clearly enough to challenge it?",
      "Did you identify the safe state, assumptions, and evidence gaps?",
      "Did you test independence, bypass control, proof testing, and maintenance concerns?",
      "Did you identify who must review and what recommendations are needed?",
    ],
  ],
  [
    "Final Learner Commitment",
    [
      "In my next SIS, SIL, LOPA, MOC, or safety-case review, I will improve my contribution by…",
      "Starting with what the safety function must detect, decide, and do.",
      "Checking what evidence supports independence, proof testing, and availability.",
      "Challenging vague SIL statements that do not define the scenario or the function.",
    ],
  ],
  [
    "Quiz Instructions",
    [
      "Answer all 10 questions using the course material.",
      "Focus on what SIS means, what a SIF must do, what SIL does and does not prove, and what evidence supports the claim.",
      "Use the quiz to test whether you can challenge a SIS/SIL claim in practical workplace language.",
    ],
  ],
  [
    "Quiz Debrief",
    [
      "Review the answers by returning to the function, the scenario, and the evidence.",
      "The strongest answers challenge independence, proof testing, bypass control, MOC, and lifecycle assurance.",
      "A SIL claim is only credible when the function works when demanded and the organisation can prove it.",
    ],
  ],
  [
    "Final Whole-Course Key Takeaways",
    [
      "SIS is a protective system used to bring the process to a safe state when specified hazardous conditions occur.",
      "A SIF must be clearly defined: what it detects, what logic decides, and what final action makes the process safe.",
      "SIL is a risk-reduction requirement or claim for a specific safety function, not a general badge of quality.",
      "A SIL claim is only credible when the function is independent enough, effective, available, tested, maintained, and supported by evidence.",
      "Bypasses, overrides, proof-test deferrals, maintenance changes, and MOC weaknesses can quietly defeat SIS protection.",
      "Safety-case, HAZOP, LOPA, MOC, and operational reviews need people who can challenge SIS assumptions without becoming functional-safety specialists.",
      "SIS creates value only when the safety function works when demanded and the organisation can prove it through lifecycle evidence.",
      COURSE_TAGLINE,
    ],
  ],
  [
    "Downloadable Tools and Templates",
    [
      "SIS and SIL Vocabulary Cheat Sheet",
      "SIF Definition Checklist",
      "Detect-Decide-Act Worksheet",
      "SIL Claim Challenge Checklist",
      "SIS Independence Challenge Checklist",
      "Proof-Test and Maintenance Evidence Checklist",
      "Bypass and Override Review Checklist",
      "SIS Lifecycle Review Checklist",
      "SIS Management of Change Checklist",
      "Safety-Case SIS Assumption Review Checklist",
      "Non-Specialist SIS Review Question Card",
      "SIS Action Closeout Evidence Checklist",
    ],
  ],
]);

function buildAutoBullets(title: string, notes: string) {
  const noteBullets = splitIntoSentenceBullets(notes);
  if (noteBullets.length) {
    return noteBullets;
  }

  return [sanitiseVisibleLine(title)];
}

async function main() {
  const sourceBuffer = await fs.readFile(SOURCE_PATH);
  const sourceDeck = await extractSlidesFromPptx(sourceBuffer);

  const slideModels: SlideModel[] = sourceDeck.slides.map((slide, index) => {
    const notes = noteTextForSlide(slide.notes);
    const isTitleSlide = index === 0;
    const title = normaliseWhitespace(slide.title);
    const bullets =
      overrideBullets.get(title) ||
      slide.bulletPoints.map((point) => sanitiseVisibleLine(point)).filter(Boolean) ||
      [];

    if (isTitleSlide) {
      return {
        layout: "Title Slide",
        title: COURSE_TITLE,
        subtitle: COURSE_SUBTITLE,
        notes,
      };
    }

    return {
      layout: "Title and Content",
      title,
      bullets: bullets.length ? bullets : buildAutoBullets(title, notes),
      notes,
    };
  });

  const toolsIndex = slideModels.findIndex((slide) => slide.title === "Final Whole-Course Key Takeaways");
  if (toolsIndex >= 0) {
    slideModels.splice(toolsIndex, 0, {
      layout: "Title and Content",
      title: "Downloadable Tools and Templates",
      bullets: overrideBullets.get("Downloadable Tools and Templates"),
      notes:
        "These tools summarise the practical checklists and question sets from the course. They help non-specialists challenge SIS and SIL claims consistently during reviews, operations, maintenance, and safety-case work.",
    });
  }

  const tempDir = await fs.mkdtemp(path.join(process.cwd(), ".tmp-sil-deck-"));
  const modelPath = path.join(tempDir, "sil-slide-model.json");

  await fs.writeFile(modelPath, JSON.stringify(slideModels, null, 2), "utf8");

  try {
    await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        path.join(process.cwd(), "scripts", "new-powerpoint-from-slide-model.ps1"),
        "-ModelJsonPath",
        modelPath,
        "-OutputPath",
        OUTPUT_PATH,
      ],
      {
        windowsHide: true,
        timeout: 20 * 60 * 1000,
        maxBuffer: 1024 * 1024,
      },
    );
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }

  console.log(
    JSON.stringify(
      {
        sourcePath: SOURCE_PATH,
        outputPath: OUTPUT_PATH,
        slideCount: slideModels.length,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
