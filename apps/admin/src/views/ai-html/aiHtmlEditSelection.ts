import type { AiHtmlEditSessionDescriptor } from "@sanqingqi/schemas";

export type AiHtmlEditSelection = {
  blockId: string | null;
  nodeId: string | null;
};

export function reconcileAiHtmlEditSelection(
  session: AiHtmlEditSessionDescriptor,
  previous: AiHtmlEditSelection | null,
): AiHtmlEditSelection {
  const previousBlock = previous?.blockId
    ? session.blocks.find((block) => block.blockId === previous.blockId)
    : undefined;
  const block = previousBlock ?? session.blocks[0];
  if (!block) return { blockId: null, nodeId: null };

  const nodeId = previous?.nodeId
    ? (block.editableNodes.find((node) => node.nodeId === previous.nodeId)
        ?.nodeId ?? null)
    : null;
  return { blockId: block.blockId, nodeId };
}
