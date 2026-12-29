import { useEffect, useMemo, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { useEditor } from "../../app/EditorContext";
import {
  describeFact,
  typeConstraintRuleLabel,
  typeConstraintSentence,
} from "../../semantics/labels";
import { fixes, type FixOption } from "../../semantics/fixes";
import {
  constraintNarrows,
  explain,
  factKey,
  factsInIssue,
  type DerivedFact,
  type ReasonerResult,
} from "../../semantics/reasoner";
import { Button } from "../ui/Button";
import styles from "./ReasonerPanel.module.css";

export type ReasonerPanelProps = {
  result: ReasonerResult;
  active: boolean;
  focus: string | null;
  onToggleRun(): void;
  onFocus(key: string | null): void;
  onApplyFix(fix: FixOption): void;
  onClose(): void;
};

type ExplanationProps = {
  doc: ReturnType<typeof useEditor>["doc"];
  steps: DerivedFact[];
};

function Explanation({ doc, steps }: ExplanationProps) {
  if (steps.length === 0) return null;
  return (
    <ol className={`why ${styles.why}`}>
      {steps.map((step, index) => (
        <li key={`${factKey(step.s, step.p, step.o)}-${index}`}>
          {step.inferred
            ? (step.because ?? describeFact(doc, step))
            : `${describeFact(doc, step)} (stated)`}
        </li>
      ))}
    </ol>
  );
}

export function ReasonerPanel({
  result,
  active,
  focus,
  onToggleRun,
  onFocus,
  onApplyFix,
}: ReasonerPanelProps) {
  const { doc } = useEditor();
  const [tab, setTab] = useState<"inferred" | "issues">("inferred");

  useEffect(() => {
    if (focus) setTab("inferred");
  }, [focus]);

  const inferredFacts = useMemo(
    () =>
      [...result.facts.entries()].filter(
        ([, fact]) => fact.inferred,
      ),
    [result],
  );
  const narrowingConstraints = useMemo(
    () =>
      [...result.constraints.values()].filter((constraint) =>
        constraintNarrows(result, constraint),
      ),
    [result],
  );
  const issueKeys = useMemo(() => factsInIssue(result), [result]);
  const inferredCount = inferredFacts.length + narrowingConstraints.length;
  const issueCount = result.contradictions.length;

  const fixesByContradiction = useMemo(() => {
    const map = new Map<string, FixOption[]>();
    for (const contradiction of result.contradictions) {
      map.set(
        contradiction.id,
        fixes(doc, result, contradiction),
      );
    }
    return map;
  }, [doc, result]);

  const factCount = inferredFacts.length;
  const status = active
    ? issueCount === 0
      ? `The reasoner found ${factCount} new fact${
          factCount === 1 ? "" : "s"
        }.`
      : `The reasoner found ${factCount} new fact${
          factCount === 1 ? "" : "s"
        } and ${issueCount} contradiction${issueCount === 1 ? "" : "s"}.`
    : "Inferred facts appear as dotted curves: green, or red when they take part in a contradiction.";

  return (
    <div className={styles.panel}>
      <div className={styles.topRow}>
        <Button
          variant="clay"
          active={active}
          aria-pressed={active}
          onClick={onToggleRun}
        >
          <span>{active ? "Stop reasoner" : "Start reasoner"}</span>
          <span
            className={styles.runDot}
            aria-hidden="true"
            data-reasoner-run-dot="true"
            data-reasoner-active={active ? "true" : "false"}
          />
        </Button>
        <p className={styles.status}>{status}</p>
      </div>

      <div className={styles.tabs} role="tablist" aria-label="Reasoner views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "inferred"}
          className={styles.tab}
          onClick={() => setTab("inferred")}
        >
          <span>Inferred</span>
          <span className={styles.tabCount} data-tone="inferred">
            {inferredCount}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "issues"}
          className={styles.tab}
          onClick={() => setTab("issues")}
        >
          <span>Issues</span>
          <span className={styles.tabCount} data-tone="issues">
            {issueCount}
          </span>
        </button>
      </div>

      {tab === "inferred" ? (
        <div className={styles.list} role="tabpanel">
          {!active ? (
            <p className={styles.idle}>
              Reasoner idle. Start the reasoner to see what it can derive
              from your rules.
            </p>
          ) : inferredCount === 0 ? (
            <p className={styles.idle}>
              Nothing to infer yet. Try a subclass chain, or a property
              with a domain.
            </p>
          ) : (
            <>
              {inferredFacts.map(([key, fact]) => {
                const focused = focus === key;
                const hasIssue = issueKeys.has(key);
                const steps = focused ? explain(result, [key]) : [];
                return (
                  <div key={key} className={styles.item}>
                    <button
                      type="button"
                      className={styles.itemButton}
                      aria-expanded={focused}
                      onClick={() =>
                        onFocus(focused ? null : key)
                      }
                    >
                      <span
                        className={`${styles.ruleBadge} ${hasIssue ? styles.ruleBadgeIssue : ""}`}
                        data-issue={hasIssue ? "true" : undefined}
                      >
                        {fact.rule ?? "Inferred"}
                        {hasIssue && (
                          <TriangleAlert
                            aria-hidden="true"
                            className={styles.ruleBadgeIcon}
                          />
                        )}
                        {hasIssue && (
                          <span className={styles.srOnly}> (has an issue)</span>
                        )}
                      </span>
                      <span className={styles.sentence}>
                        {describeFact(doc, fact)}
                      </span>
                    </button>
                    {focused && (
                      <Explanation doc={doc} steps={steps} />
                    )}
                  </div>
                );
              })}
              {narrowingConstraints.map((constraint) => {
                const itemKey = `constraint:${constraint.key}`;
                const focused = focus === itemKey;
                const steps = focused
                  ? explain(result, [constraint.from])
                  : [];
                return (
                  <div key={itemKey} className={styles.item}>
                    <button
                      type="button"
                      className={styles.itemButton}
                      aria-expanded={focused}
                      onClick={() =>
                        onFocus(focused ? null : itemKey)
                      }
                    >
                      <span className={styles.ruleBadge}>
                        {typeConstraintRuleLabel(doc, constraint)}
                      </span>
                      <span className={styles.sentence}>
                        {typeConstraintSentence(doc, constraint)}
                      </span>
                    </button>
                    {focused && (
                      <>
                        <p className={styles.because}>
                          {constraint.because}
                        </p>
                        <Explanation doc={doc} steps={steps} />
                      </>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>
      ) : (
        <div className={styles.list} role="tabpanel">
          {!active ? (
            <p className={styles.idle}>
              Start the reasoner to check for issues.
            </p>
          ) : issueCount === 0 ? (
            <p className={styles.idle}>
              No issues found. Mark two classes as disjoint, then put one
              individual in both, or give a property a domain that
              conflicts with a type.
            </p>
          ) : (
            result.contradictions.map((contradiction) => {
              const options =
                fixesByContradiction.get(contradiction.id) ?? [];
              const trace = explain(result, contradiction.from);
              return (
                <div
                  key={contradiction.id}
                  className={styles.issue}
                >
                  <div className={styles.issueHead}>
                    <TriangleAlert aria-hidden="true" />
                    <p>{contradiction.because}</p>
                  </div>
                  <Explanation doc={doc} steps={trace} />
                  <div className={styles.fixBox}>
                    <strong>Ways to fix this</strong>
                    {options.length === 0 ? (
                      <p className={styles.idle}>
                        No single-step fix found.
                      </p>
                    ) : (
                      options.map((fix) => (
                        <button
                          key={fix.id}
                          type="button"
                          className={styles.fixButton}
                          onClick={() => onApplyFix(fix)}
                        >
                          <span className={styles.layerChip}>
                            {fix.layer === "data"
                              ? "Fix the data"
                              : "Change the rules"}
                          </span>{" "}
                          <span>{fix.label}</span>
                        </button>
                      ))
                    )}
                    <p className={styles.fixNote}>
                      Only fixes that remove this contradiction are
                      listed. Logic can&apos;t tell you which fix is
                      right; that&apos;s a call for whoever owns the
                      data.
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
