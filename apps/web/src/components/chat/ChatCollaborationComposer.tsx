import { useGT } from "gt-react";
import { useLayoutEffect, useRef, type ComponentProps } from "react";
import { Button } from "../ui/button";
import { WeaveChatComposer } from "../workflows/WeaveStartDialog";
import { type ComposerThreadTarget, useComposerDraftStore } from "../../composerDraftStore";
import { cn } from "../../lib/utils";
import { DraftHeroHeadline } from "./DraftHeroHeadline";

type Props = Omit<
  ComponentProps<typeof WeaveChatComposer>,
  "goal" | "onGoalChange" | "blockedReason"
> &
  ComponentProps<typeof DraftHeroHeadline> & {
    draftTarget: ComposerThreadTarget;
    visible: boolean;
    needsWorktree: boolean;
    onUseProjectFolder: () => void;
    onSingleChat: () => void;
  };

export default function ChatCollaborationComposer({
  draftTarget,
  visible,
  draftId,
  activeProjectRef,
  activeProjectTitle,
  needsWorktree,
  onUseProjectFolder,
  onSingleChat,
  ...form
}: Props) {
  const gt = useGT();
  const goal = useComposerDraftStore((store) => store.getComposerDraft(draftTarget)?.prompt ?? "");
  const setPrompt = useComposerDraftStore((store) => store.setPrompt);
  const section = useRef<HTMLElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focus the new goal only when switching composers leaves focus on the document
  useLayoutEffect(() => {
    if (visible && document.activeElement === document.body) {
      section.current?.querySelector("textarea")?.focus({ preventScroll: true });
    }
  }, [visible]);

  return (
    <section
      ref={section}
      hidden={!visible}
      aria-label={gt("Two-model collaboration")}
      className="scrollbar-gutter-both absolute inset-0 z-20 overflow-y-auto bg-background"
    >
      <div
        className={cn(
          "mx-auto flex min-h-full w-full max-w-(--chat-content-max-width) flex-col gap-4 px-5 py-6",
          draftId ? "justify-center" : "justify-end",
        )}
      >
        {draftId ? (
          <DraftHeroHeadline
            draftId={draftId}
            activeProjectRef={activeProjectRef}
            activeProjectTitle={activeProjectTitle}
          />
        ) : null}
        <WeaveChatComposer
          {...form}
          goal={goal}
          onGoalChange={(value) => setPrompt(draftTarget, value)}
          onStarted={(runId) => {
            const draft = useComposerDraftStore.getState().getComposerDraft(draftTarget);
            if (draft?.prompt === goal) setPrompt(draftTarget, "");
            form.onStarted(runId);
          }}
          blockedReason={
            needsWorktree
              ? gt(
                  "This worktree has not been created yet. Choose the current project folder to start a collaboration.",
                )
              : null
          }
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          {needsWorktree ? (
            <Button variant="outline" size="xs" onClick={onUseProjectFolder}>
              {gt("Use current project folder")}
            </Button>
          ) : null}
          <Button className="ms-auto" variant="ghost" size="xs" onClick={onSingleChat}>
            {gt("Single-model chat")}
          </Button>
        </div>
      </div>
    </section>
  );
}
