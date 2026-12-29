import { useMemo } from "react";
import { Copy, Download } from "lucide-react";
import { useEditor } from "../../app/EditorContext";
import { nameOf, propertyRecord } from "../../domain/queries";
import type { Document } from "../../domain/types";
import {
  iriCollisions,
  pairingExtras,
  toTurtle,
} from "../../semantics/owl";
import {
  copyText,
  downloadTurtle,
  slugify,
} from "../../storage/download";
import { Button } from "../ui/Button";
import styles from "./OwlPanel.module.css";

export type OwlPanelProps = { doc: Document };

function formatNameList(names: string[]): string {
  const quoted = names.map((name) => `"${name}"`);
  if (quoted.length === 1) return quoted[0];
  if (quoted.length === 2) return `${quoted[0]} and ${quoted[1]}`;
  return `${quoted.slice(0, -1).join(", ")}, and ${
    quoted[quoted.length - 1]
  }`;
}

export function OwlPanel({ doc }: OwlPanelProps) {
  const { notify } = useEditor();

  const turtle = useMemo(() => toTurtle(doc), [doc]);
  const extras = useMemo(() => pairingExtras(doc), [doc]);
  const collisions = useMemo(() => iriCollisions(doc), [doc]);

  const extraLines = useMemo(() => {
    const groups = new Map<
      string,
      { name: string; pairs: string[] }
    >();
    for (const extra of extras) {
      const name =
        propertyRecord(doc, extra.propertyId)?.name ??
        nameOf(doc, extra.propertyId) ??
        extra.propertyId;
      let group = groups.get(extra.propertyId);
      if (!group) {
        group = { name, pairs: [] };
        groups.set(extra.propertyId, group);
      }
      const from = nameOf(doc, extra.domainId) ?? extra.domainId;
      const to = nameOf(doc, extra.rangeId) ?? extra.rangeId;
      group.pairs.push(`${from} → ${to}`);
    }
    return [...groups.values()].map(
      (group) =>
        `OWL allows extra class pairs for "${group.name}": ${group.pairs.join(" · ")}.`,
    );
  }, [doc, extras]);

  const collisionLines = useMemo(
    () =>
      collisions.map(
        (group) =>
          `Names ${formatNameList(group.names)} share the IRI base ex:${group.localName}; suffixes were added in document order.`,
      ),
    [collisions],
  );

  const copyToClipboard = async () => {
    const ok = await copyText(turtle);
    notify(ok ? "Turtle copied" : "Copy failed", ok ? "success" : "error");
  };

  const downloadFile = () => {
    try {
      downloadTurtle(doc.name, turtle);
      notify("OWL exported · " + slugify(doc.name) + ".ttl");
    } catch {
      notify("Download failed", "error");
    }
  };

  return (
    <div className={styles.panel}>
      <div className={styles.actions}>
        <Button variant="outline" onClick={copyToClipboard}>
          <Copy aria-hidden="true" />
          Copy
        </Button>
        <Button variant="outline" onClick={downloadFile}>
          <Download aria-hidden="true" />
          Download .ttl
        </Button>
      </div>

      {extraLines.length > 0 && (
        <div className={styles.notice} role="note">
          {extraLines.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <p className={styles.noticeNote}>
            The canvas keeps its listed class connections; OWL only
            carries a union of domains and ranges.
          </p>
        </div>
      )}

      {collisionLines.length > 0 && (
        <div className={styles.notice} role="note">
          {collisionLines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}

      <p className={styles.statedNote}>
        This serializes the stated model. Inferred facts are not
        included.
      </p>

      <div className={styles.codeFrame}>
        <pre aria-label="OWL Turtle" tabIndex={0}>
          {turtle}
        </pre>
      </div>
    </div>
  );
}
