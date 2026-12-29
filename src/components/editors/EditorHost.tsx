import { useEditor } from "../../app/EditorContext";
import { isNewClassDraft } from "../../app/drawerCards";
import type { EditorDraft } from "../../app/sessionReducer";
import { Button } from "../ui/Button";
import { ClassForm } from "./ClassForm";
import { ConnectionForm } from "./ConnectionForm";
import { FactForm } from "./FactForm";
import { GraphNameForm } from "./GraphNameForm";
import { IndividualForm } from "./IndividualForm";
import { LinkForm } from "./LinkForm";
import { MembershipForm } from "./MembershipForm";
import { PropertyForm } from "./PropertyForm";
import { RemoveDialog } from "./RemoveDialog";
import styles from "./EditorHost.module.css";

export function EditorHost() {
  const { session, updateSession } = useEditor();
  const draft = session.draft;
  if (!draft) return null;
  if (isNewClassDraft(draft)) return null;
  // The type guard removes every class variant from the false branch;
  // re-widen so the remaining (edit-class) case stays reachable below.
  const shownDraft = draft as EditorDraft;
  const key = JSON.stringify(shownDraft);

  if (shownDraft.kind === "remove") {
    return <RemoveDialog key={key} draft={shownDraft} />;
  }

  const form = (() => {
    switch (shownDraft.kind) {
      case "class":
        return <ClassForm draft={shownDraft} />;
      case "individual":
        return <IndividualForm draft={shownDraft} />;
      case "connection":
        return <ConnectionForm draft={shownDraft} />;
      case "property":
        return <PropertyForm draft={shownDraft} />;
      case "link":
        return <LinkForm draft={shownDraft} />;
      case "membership":
        return <MembershipForm draft={shownDraft} />;
      case "fact":
        return <FactForm draft={shownDraft} />;
      case "graphName":
        return <GraphNameForm draft={shownDraft} />;
      default:
        return null;
    }
  })();

  return (
    <>
      <div key={key} hidden={session.picking !== null}>
        {form}
      </div>
      {session.picking !== null && (
        <div className={`panel ${styles.pickBanner}`}>
          <span>Choose a class on the board</span>
          <Button
            variant="outline"
            className={styles.bannerButton}
            onClick={() =>
              updateSession({ type: "cancelPicking" })
            }
          >
            Cancel
          </Button>
        </div>
      )}
    </>
  );
}
