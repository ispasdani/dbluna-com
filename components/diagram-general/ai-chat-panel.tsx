"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { useConvexAuth, useQuery } from "convex/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import {
  AlertCircle,
  ArrowUp,
  ArrowUpRight,
  Check,
  CircleSlash,
  Clock,
  Columns3,
  Link,
  Loader2,
  Lock,
  Pencil,
  RotateCcw,
  ShoppingCart,
  Square,
  SquarePen,
  StickyNote,
  Table,
  Trash2,
  WandSparkles,
  X,
  type LucideIcon,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useCanvasStore } from "@/store/useCanvasStore";
import { generateDbmlFromCanvas } from "@/lib/generator/dbml-generator";
import { useUpgradeToastStore } from "@/store/useUpgradeToastStore";
import { useAiChatStore } from "@/store/useAiChatStore";
import { applyToolCall } from "@/lib/ai/tool-executor";
import { formatAiChatError } from "@/lib/ai/chat-error";
import {
  creditsRemainingPercent,
  nextRefillDate,
  type AiChatStreamMetadata,
} from "@/lib/ai-credits";
import { useCloudAiChatSync } from "@/hooks/use-cloud-ai-chat-sync";
import { api } from "@/convex/_generated/api";
import styles from "./ai-chat.module.scss";

type MessagePart = UIMessage["parts"][number];

const isToolPart = (part: MessagePart) => part.type === "dynamic-tool" || part.type.startsWith("tool-");

// Icon and in-progress wording per tool. The finished line is the tool's own
// output string ("Added table "users" with 4 column(s).").
const TOOL_META: Record<string, { icon: LucideIcon; verb: string }> = {
  add_table: { icon: Table, verb: "Adding table" },
  update_table: { icon: Pencil, verb: "Updating table" },
  delete_table: { icon: Trash2, verb: "Deleting table" },
  add_column: { icon: Columns3, verb: "Adding a column to" },
  update_column: { icon: Pencil, verb: "Updating a column on" },
  delete_column: { icon: Trash2, verb: "Deleting a column from" },
  add_relationship: { icon: Link, verb: "Connecting" },
  add_note: { icon: StickyNote, verb: "Adding a note" },
  add_area: { icon: Square, verb: "Adding an area" },
};

/** One change Luna made (or is making) to the canvas. */
function ToolAction({ part }: { part: MessagePart }) {
  const toolName =
    part.type === "dynamic-tool" ? (part as { toolName: string }).toolName : part.type.replace(/^tool-/, "");
  const state = (part as { state?: string }).state;
  const errorText = (part as { errorText?: string }).errorText;
  const output = (part as { output?: unknown }).output;
  const input = (part as { input?: Record<string, unknown> }).input ?? {};

  const isRunning = state === "input-streaming" || state === "input-available";
  const isError = state === "output-error" || !!errorText || (typeof output === "string" && output.startsWith("Error"));
  const meta = TOOL_META[toolName];
  const Icon = meta?.icon ?? WandSparkles;

  const subject = [input.name, input.tableName, input.sourceTable, input.title].find(
    (v): v is string => typeof v === "string" && v.length > 0
  );
  const text = isRunning
    ? `${meta?.verb ?? toolName}${subject ? ` ${subject}` : ""}…`
    : isError
      ? (errorText ?? String(output)).replace(/^Error:\s*/, "")
      : typeof output === "string"
        ? output
        : toolName;

  return (
    <div className={styles.action} data-state={isRunning ? "running" : isError ? "error" : "done"}>
      <span className={styles.actionIcon}>
        <Icon className="size-3" />
      </span>
      <span className={styles.actionText} title={text}>
        {text}
      </span>
      <span className={styles.actionState}>
        {isRunning ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : isError ? (
          <X className="size-2.5" strokeWidth={3} />
        ) : (
          <Check className="size-2.5" strokeWidth={3} />
        )}
      </span>
    </div>
  );
}

const REMARK_PLUGINS = [remarkGfm];

/** Luna's turn: text parts as markdown, runs of tool calls as one card. */
function AssistantParts({ parts }: { parts: MessagePart[] }) {
  const blocks: ({ kind: "text"; text: string } | { kind: "tools"; parts: MessagePart[] })[] = [];
  for (const part of parts) {
    if (part.type === "text") {
      if (part.text.trim()) blocks.push({ kind: "text", text: part.text });
    } else if (isToolPart(part)) {
      const last = blocks[blocks.length - 1];
      if (last?.kind === "tools") last.parts.push(part);
      else blocks.push({ kind: "tools", parts: [part] });
    }
  }

  return (
    <>
      {blocks.map((block, i) =>
        block.kind === "text" ? (
          <div key={i} className={styles.prose}>
            <ReactMarkdown remarkPlugins={REMARK_PLUGINS}>{block.text}</ReactMarkdown>
          </div>
        ) : (
          <div key={i} className={styles.actions}>
            {block.parts.map((part, j) => (
              <ToolAction key={j} part={part} />
            ))}
          </div>
        )
      )}
    </>
  );
}

interface AiChatPanelProps {
  readOnly?: boolean;
  isOpen?: boolean;
  onClose?: () => void;
}

// Empty-state starters. Clicking one only fills the composer — sending spends
// a credit, so the user still confirms with Enter.
const SUGGESTIONS: { icon: LucideIcon; title: string; hint: string; prompt: string }[] = [
  {
    icon: Table,
    title: "Start with users",
    hint: "Email, password hash, profile fields",
    prompt: "Add a users table with id, email, password hash, name and timestamps",
  },
  {
    icon: ShoppingCart,
    title: "Sketch an orders flow",
    hint: "Customers, products, orders, line items",
    prompt: "Model an orders system with customers, products, orders and order items",
  },
  {
    icon: Link,
    title: "Find missing links",
    hint: "Spot foreign keys that should exist",
    prompt: "Look at my schema and suggest relationships that are missing",
  },
  {
    icon: Clock,
    title: "Track changes over time",
    hint: "created_at / updated_at on every table",
    prompt: "Add created_at and updated_at timestamps to every table",
  },
];

// Chat history is diagram-scoped and IndexedDB-persisted (useAiChatStore),
// local-only for v1. Gating the whole panel on hydration and keying the
// inner component by diagramId means useChat's `messages` init option always
// sees the right diagram's history on first render — no post-mount
// setMessages() call needed, which would otherwise race the persist effect
// below (both fire on mount; the persist effect would win and clobber the
// just-loaded history with the pre-load empty array).
export function AiChatPanel({ readOnly = false, isOpen = true, onClose }: AiChatPanelProps) {
  const diagramId = useCanvasStore((s) => s.activeDiagramId) ?? "unsaved";
  const hasHydrated = useAiChatStore((s) => s.hasHydrated);

  if (!hasHydrated) {
    return <div className={styles.panel} />;
  }

  return (
    <AiChatPanelInner
      key={diagramId}
      diagramId={diagramId}
      readOnly={readOnly}
      isOpen={isOpen}
      onClose={onClose}
    />
  );
}

function AiChatPanelInner({
  diagramId,
  readOnly = false,
  isOpen = true,
  onClose,
}: AiChatPanelProps & { diagramId: string }) {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const isNearBottomRef = useRef(true);

  // docs/archive/plans/ai-chat-credits-and-sync-plan.md, Phase 1: live balance for the header
  // counter and the "out of credits" composer state. The route independently
  // re-checks and spends a credit server-side on every send — this query is
  // UX only, never the enforcement boundary.
  const { isAuthenticated } = useConvexAuth();
  const plan = useQuery(
    api.users.getCurrentUserPlan,
    !readOnly && isAuthenticated ? {} : "skip"
  );
  const outOfCredits = !readOnly && plan !== undefined && plan.isPro && plan.credits <= 0;

  // Shown as a share of the month's allowance, never as a count. A credit is
  // a unit of cost, not a message (lib/ai-credits.ts) — a big multi-step edit
  // on a large diagram legitimately costs several — so a count would read as a
  // penalty ("that message cost you 12!") for what is simply a bigger job. A
  // proportion reads as what it is, and it keeps the underlying unit an
  // implementation detail we can retune without anyone relearning a number.
  //
  // The balance can be negative: the final turn of a month settles after it
  // runs, so an overdraft is expected and shows as empty.
  const creditsRemaining = Math.max(plan?.credits ?? 0, 0);
  const settledPercent = creditsRemainingPercent(creditsRemaining);
  const refillsOn = nextRefillDate().toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });

  const { messages, sendMessage, addToolOutput, setMessages, stop, regenerate, clearError, status, error } = useChat({
    id: diagramId,
    messages: useAiChatStore.getState().getMessages(diagramId),
    transport: new DefaultChatTransport({
      api: "/api/ai-chat",
      // Regenerated fresh per request straight from the live store, so the
      // model always sees the current schema rather than a stale snapshot.
      body: () => {
        const { tables, relationships, enums, tableGroups, project } =
          useCanvasStore.getState();
        return {
          dbml: generateDbmlFromCanvas(tables, relationships, {
            project,
            enums,
            tableGroups,
          }),
        };
      },
    }),
    // Client-side tool execution: the server only declares tools (no
    // `execute`), so calls stream here as events. Run them against the store
    // and report the result back so the model can confirm what happened.
    async onToolCall({ toolCall }) {
      if (toolCall.dynamic) return;
      const output = await applyToolCall(toolCall.toolName, toolCall.input);
      addToolOutput({ tool: toolCall.toolName as never, toolCallId: toolCall.toolCallId, output });
    },
  });

  const isBusy = status === "submitted" || status === "streaming";

  // The route streams the balance as message metadata on every step boundary,
  // so a long multi-step refactor visibly draws the gauge down as it works
  // instead of jumping once at the end. The Convex query is authoritative and
  // takes back over the moment the turn settles.
  const lastMeta = messages.at(-1)?.metadata as AiChatStreamMetadata | undefined;
  const creditsPercent =
    isBusy && typeof lastMeta?.creditsPercent === "number"
      ? lastMeta.creditsPercent
      : settledPercent;
  const lowCredits = creditsRemaining > 0 && creditsPercent <= 10;

  // A turn halted at a step boundary because the allowance ran out. Worth
  // saying explicitly: the schema is half-changed and the user needs to know
  // that's why, not assume the model gave up or broke.
  const stoppedForBudget = !isBusy && lastMeta?.stoppedForBudget === true;

  const creditsLabel = `${creditsPercent}% of this month's AI allowance left — resets ${refillsOn}`;

  // docs/archive/plans/ai-chat-credits-and-sync-plan.md, Phase 2: no-op unless this diagram is
  // cloud-synced. Pull/merge happens inside the hook; push fires below once
  // a turn actually completes.
  const { pushMessages, clearCloudMessages } = useCloudAiChatSync(diagramId, setMessages, !readOnly && isAuthenticated);
  const isInitialMount = useRef(true);
  useEffect(() => {
    // Skip the first run after mount so opening the panel doesn't re-push
    // the whole seeded/cloud-merged history — same reasoning as
    // use-cloud-autosave.ts's own isInitialMount guard.
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    if (status !== "ready") return;
    pushMessages(messages);
  }, [status, messages, pushMessages]);

  useEffect(() => {
    if (!isNearBottomRef.current) return;
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: status === "streaming" ? "auto" : "smooth",
    });
  }, [messages, status]);

  useEffect(() => {
    useAiChatStore.getState().setMessages(diagramId, messages);
  }, [diagramId, messages]);

  // Cross-browser auto-grow for the composer textarea (supplements CSS
  // `field-sizing: content` in browsers without support yet).
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  // Focus the composer whenever the sidebar opens.
  useEffect(() => {
    if (!isOpen || readOnly || outOfCredits) return;
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [isOpen, readOnly, outOfCredits]);

  const handleClearChat = () => {
    if (readOnly || isBusy) return;
    clearError();
    clearCloudMessages(messages);
    setMessages([]);
    useAiChatStore.getState().clearMessages(diagramId);
    inputRef.current?.focus();
  };

  const handleSend = () => {
    if (readOnly) {
      useUpgradeToastStore.getState().trigger("ai-chat");
      return;
    }
    if (outOfCredits) return;
    const text = input.trim();
    if (!text || isBusy) return;
    isNearBottomRef.current = true;
    sendMessage({ text });
    setInput("");
  };

  const last = messages[messages.length - 1];
  const waiting = status === "submitted" && last?.role === "user";

  return (
    <div className={styles.panel}>
      <div className={styles.header}>
        <span className={styles.mark}>
          <WandSparkles className="size-4" />
        </span>
        <span className={styles.headText}>
          <b>Luna AI</b>
          <small>Edits this diagram as you chat</small>
        </span>
        {plan?.isPro && (
          <span
            className={styles.credits}
            data-empty={outOfCredits}
            data-low={lowCredits}
            title={creditsLabel}
            aria-label={creditsLabel}
          >
            <span className={styles.creditsGauge} aria-hidden="true">
              <span
                className={styles.creditsGaugeFill}
                style={{ width: `${creditsPercent}%` }}
              />
            </span>
            {`${creditsPercent}%`}
          </span>
        )}
        {!readOnly && messages.length > 0 && (
          <button
            type="button"
            onClick={handleClearChat}
            disabled={isBusy}
            className={styles.iconBtn}
            title="New chat"
            aria-label="Start a new chat"
          >
            <SquarePen className="size-4" />
          </button>
        )}
        {onClose && (
          <button type="button" onClick={onClose} className={styles.iconBtn} title="Close" aria-label="Close Luna AI">
            <X className="size-4" />
          </button>
        )}
      </div>

      <div
        ref={scrollRef}
        className={styles.scroll}
        onScroll={() => {
          const el = scrollRef.current;
          if (!el) return;
          isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
        }}
      >
        {messages.length === 0 && (
          <div className={styles.empty}>
            <div className={styles.intro}>
              <span className={`${styles.mark} ${styles.markLg}`}>
                <WandSparkles className="size-5" />
              </span>
              <h3>Describe it, Luna draws it.</h3>
              <p>
                Ask for new tables, changes to existing ones, or questions about how your schema fits together. Changes
                land straight on the canvas.
              </p>
            </div>

            <div>
              <span className={styles.label}>Try one of these</span>
              <div className={styles.starters}>
                {SUGGESTIONS.map(({ icon: Icon, title, hint, prompt }) => (
                  <button
                    key={title}
                    type="button"
                    onClick={() => {
                      if (readOnly) {
                        useUpgradeToastStore.getState().trigger("ai-chat");
                        return;
                      }
                      setInput(prompt);
                      inputRef.current?.focus();
                    }}
                    className={styles.starter}
                  >
                    <span className={styles.starterIcon}>
                      <Icon className="size-3.5" />
                    </span>
                    <span className={styles.starterText}>
                      <b>{title}</b>
                      <small>{hint}</small>
                    </span>
                    <ArrowUpRight className={`size-3.5 ${styles.starterArrow}`} />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {messages.map((message) =>
          message.role === "user" ? (
            <div key={message.id} className={styles.user}>
              {message.parts.map((part, i) => (part.type === "text" ? <Fragment key={i}>{part.text}</Fragment> : null))}
            </div>
          ) : (
            <div key={message.id} className={styles.assistant}>
              <span className={styles.mark}>
                <WandSparkles className="size-3" />
              </span>
              <div className={styles.assistantBody}>
                <AssistantParts parts={message.parts} />
              </div>
            </div>
          )
        )}

        {waiting && (
          <div className={styles.assistant}>
            <span className={styles.mark}>
              <WandSparkles className="size-3" />
            </span>
            <div className={styles.typing} aria-label="Luna is thinking">
              <span />
              <span />
              <span />
            </div>
          </div>
        )}

        {error && (
          <div className={styles.error}>
            <AlertCircle className="size-3.5" />
            <div className={styles.errorBody}>
              <span>{formatAiChatError(error)}</span>
              <div className={styles.errorActions}>
                {!isBusy && !outOfCredits && messages.length > 0 && (
                  <button
                    type="button"
                    className={styles.errorBtn}
                    onClick={() => {
                      clearError();
                      void regenerate();
                    }}
                  >
                    <RotateCcw className="size-3" />
                    Retry
                  </button>
                )}
                <button type="button" className={styles.errorBtn} onClick={clearError}>
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className={styles.composerWrap}>
        {readOnly ? (
          <button type="button" onClick={() => useUpgradeToastStore.getState().trigger("ai-chat")} className={styles.notice}>
            <span className={styles.noticeIcon}>
              <Lock className="size-3.5" />
            </span>
            <span>
              Chat is on Pro
              <small>Upgrade to let Luna edit your diagrams.</small>
            </span>
            <span className={styles.noticeCta}>Upgrade</span>
          </button>
        ) : outOfCredits ? (
          <div className={styles.notice}>
            <span className={styles.noticeIcon}>
              <CircleSlash className="size-3.5" />
            </span>
            <span>
              {stoppedForBudget ? "Stopped partway" : "AI allowance used up"}
              <small>
                {stoppedForBudget
                  ? `Your allowance ran out mid-request, so only part of that change was applied. Resets on ${refillsOn}.`
                  : `Resets on ${refillsOn}.`}
              </small>
            </span>
          </div>
        ) : (
          <div className={styles.composer}>
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Describe a table, a change, or a question…"
              rows={1}
            />
            <div className={styles.composerFoot}>
              <span>
                <kbd>Enter</kbd> to send · <kbd>Shift</kbd> + <kbd>Enter</kbd> for a new line
              </span>
              <button
                type="button"
                className={isBusy ? styles.stop : styles.send}
                onClick={isBusy ? () => void stop() : handleSend}
                disabled={!isBusy && (!input.trim() || outOfCredits)}
                title={isBusy ? "Stop generating" : "Send"}
                aria-label={isBusy ? "Stop generating" : "Send"}
              >
                {isBusy ? <Square className="size-3 fill-current" /> : <ArrowUp className="size-4" />}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
