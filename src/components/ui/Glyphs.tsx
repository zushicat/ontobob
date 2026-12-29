import { Box, Dog } from "lucide-react";

type GlyphProps = { className?: string };

export function ClassGlyph({ className }: GlyphProps) {
  return <Box className={className} strokeWidth={1.75} aria-hidden="true" />;
}

export function IndividualGlyph({ className }: GlyphProps) {
  return <Dog className={className} strokeWidth={1.6} aria-hidden="true" />;
}
