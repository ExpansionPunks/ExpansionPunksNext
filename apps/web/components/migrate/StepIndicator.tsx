import { STEPS, type Step, type StepMark } from "@/lib/migration-flow";

type DisplayStep = {
  id: "choose" | "review" | "migrate" | "done";
  label: string;
  mark: StepMark;
};

const LABEL: Record<Step, string> = {
  connect: "Connect",
  choose: "Choose",
  review: "Confirm",
  approve: "Approve",
  migrate: "Migrate",
  done: "Onchain",
};

function collapseSteps(marks: Record<Step, StepMark>): {
  steps: DisplayStep[];
  progressPct: number;
  connecting: boolean;
} {
  const connecting = marks.connect === "current";
  const migrateMark: StepMark =
    marks.approve === "current" || marks.migrate === "current"
      ? "current"
      : marks.done === "current"
        ? "complete"
        : "upcoming";

  const steps: DisplayStep[] = [
    { id: "choose", label: connecting ? "Connect" : "Choose", mark: connecting ? "current" : marks.choose },
    { id: "review", label: "Confirm", mark: marks.review },
    { id: "migrate", label: "Migrate", mark: migrateMark },
    { id: "done", label: "Onchain", mark: marks.done },
  ];

  const activeIndex = steps.findIndex((s) => s.mark === "current");
  const progressPct = activeIndex <= 0 ? 0 : (activeIndex / (steps.length - 1)) * 100;

  return { steps, progressPct, connecting };
}

/** Focused 4-step editorial progress bar with smooth track fill. */
export function StepIndicator({ marks }: { marks: Record<Step, StepMark> }) {
  const { steps, progressPct } = collapseSteps(marks);

  return (
    <div className="migrate-progress" data-testid="migrate-steps">
      <div className="migrate-progress-track" aria-hidden="true">
        <span className="migrate-progress-fill" style={{ width: `${progressPct}%` }} />
      </div>
      <ol className="migrate-steps" aria-label="Migration steps">
        {steps.map((step, index) => (
          <li
            key={step.id}
            data-mark={step.mark}
            data-testid={`migrate-step-${step.id}`}
            aria-current={step.mark === "current" ? "step" : undefined}
          >
            <span className="migrate-step-pip" aria-hidden="true">
              {step.mark === "complete" ? "✓" : index + 1}
            </span>
            <span className="migrate-step-label">{step.label}</span>
            {step.mark === "complete" ? <span className="visually-hidden">, done</span> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

export const stepLabel = (step: Step) => LABEL[step];
export const stepNumber = (step: Step) => STEPS.indexOf(step) + 1;
