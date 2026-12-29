import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useEditor } from "../../app/EditorContext";
import type { EditorDraft } from "../../app/sessionReducer";
import { remove } from "../../domain/commands";
import { planRemoval } from "../../domain/impact";
import { connectionsOf, factsOfProperty, nameOf } from "../../domain/queries";
import type { RemovalTarget } from "../../domain/types";
import { Button } from "../ui/Button";
import styles from "./RemoveDialog.module.css";

type RemoveDraft = Extract<EditorDraft, { kind: "remove" }>;

const TITLES: Record<RemovalTarget["kind"], string> = {
  class: "Remove class?",
  individual: "Remove individual?",
  property: "Delete property?",
  connection: "Remove connection?",
  classLink: "Remove class link?",
  membership: "Remove membership?",
  assertion: "Remove fact?",
};

const CONFIRM_LABELS: Record<RemovalTarget["kind"], string> = {
  class: "Remove class",
  individual: "Remove individual",
  property: "Delete property",
  connection: "Remove connection",
  classLink: "Remove class link",
  membership: "Remove membership",
  assertion: "Remove fact",
};

export function RemoveDialog({ draft }: { draft: RemoveDraft }) {
  const { doc, run, requestCloseDraft, notify } = useEditor();
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [alsoDeleteProperty, setAlsoDeleteProperty] = useState(false);
  const [error, setError] = useState("");
  const target = draft.target;

  useEffect(() => {
    cancelRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        void requestCloseDraft();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [requestCloseDraft]);

  const effectiveTarget: RemovalTarget = useMemo(() => {
    if (target.kind === "connection" && alsoDeleteProperty) {
      return { ...target, alsoDeleteProperty: true };
    }
    return target;
  }, [target, alsoDeleteProperty]);

  const planResult = useMemo(() => {
    try {
      return { plan: planRemoval(doc, effectiveTarget), error: "" };
    } catch (caught) {
      return {
        plan: null,
        error:
          caught instanceof Error ? caught.message : "Could not plan removal",
      };
    }
  }, [doc, effectiveTarget]);

  const connection =
    target.kind === "connection"
      ? doc.propertyConnections.find((record) => record.id === target.id)
      : undefined;
  const property = connection
    ? doc.properties.find((record) => record.id === connection.propertyId)
    : undefined;
  const isLast =
    property !== undefined &&
    connectionsOf(doc, property.id).length === 1;
  const factsCount = property ? factsOfProperty(doc, property.id).length : 0;

  const targetLabel = (() => {
    switch (target.kind) {
      case "class":
      case "individual":
      case "property":
        return nameOf(doc, target.id) ?? target.id;
      case "connection": {
        if (!connection) return target.id;
        const propertyName =
          nameOf(doc, connection.propertyId) ?? connection.propertyId;
        const from =
          connection.domainId === undefined
            ? "No class"
            : (nameOf(doc, connection.domainId) ?? connection.domainId);
        const to =
          connection.rangeId === undefined
            ? "No class"
            : (nameOf(doc, connection.rangeId) ?? connection.rangeId);
        return `${from} ${propertyName} ${to}`;
      }
      case "classLink": {
        const link = doc.classLinks.find((record) => record.id === target.id);
        if (!link) return target.id;
        const from = nameOf(doc, link.sourceId) ?? link.sourceId;
        const to = nameOf(doc, link.targetId) ?? link.targetId;
        return link.kind === "subclass"
          ? `${from} → ${to}`
          : `${from} ↔ ${to}`;
      }
      case "membership": {
        const membership = doc.memberships.find(
          (record) => record.id === target.id,
        );
        if (!membership) return target.id;
        const individual =
          nameOf(doc, membership.individualId) ?? membership.individualId;
        const className = nameOf(doc, membership.classId) ?? membership.classId;
        return `${individual} → ${className}`;
      }
      case "assertion": {
        const assertion = doc.assertions.find(
          (record) => record.id === target.id,
        );
        if (!assertion) return target.id;
        const subject = nameOf(doc, assertion.subjectId) ?? assertion.subjectId;
        const predicate =
          nameOf(doc, assertion.propertyId) ?? assertion.propertyId;
        const object = nameOf(doc, assertion.objectId) ?? assertion.objectId;
        return `${subject} ${predicate} ${object}`;
      }
    }
  })();

  const displayError = planResult.error || error;
  const plan = planResult.plan;

  const handleConfirm = () => {
    setError("");
    if (!plan) return;
    try {
      run((current) => remove(current, effectiveTarget));
      notify("Removed");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not remove");
    }
  };

  return (
    <div
      className={styles.backdrop}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          void requestCloseDraft();
        }
      }}
    >
      <div
        className={`panel ${styles.dialog}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h2 id={titleId}>{TITLES[target.kind]}</h2>
        <p className={styles.lead}>
          Remove {targetLabel} from this graph?
        </p>

        {target.kind === "connection" && isLast && property && (
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              checked={alsoDeleteProperty}
              onChange={(event) => {
                setAlsoDeleteProperty(event.target.checked);
                setError("");
              }}
            />
            {`Also delete property "${property.name}" (${factsCount} facts)`}
          </label>
        )}

        {plan && plan.items.length > 0 && (
          <div className={styles.items}>
            {plan.items.map((item) => (
              <div
                key={`${item.kind}-${item.id}`}
                className={`impact ${styles.item}`}
              >
                {item.text}
              </div>
            ))}
          </div>
        )}

        {displayError && (
          <small role="alert" className={styles.error}>
            {displayError}
          </small>
        )}

        <div className={styles.actions}>
          <Button
            ref={cancelRef}
            variant="outline"
            onClick={() => {
              void requestCloseDraft();
            }}
          >
            Cancel
          </Button>
          {plan && !planResult.error && (
            <Button variant="danger" onClick={handleConfirm}>
              {CONFIRM_LABELS[target.kind]}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
