import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Loader2,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  PendingPermissionRequest,
  PendingQuestionRequest,
} from '../lib/opencode';
import { extractHexColors } from './DesignVisualCards';

interface InteractivePromptCardProps {
  questionRequest: PendingQuestionRequest | null;
  permissionRequest: PendingPermissionRequest | null;
  onReplyQuestion: (requestID: string, answers: string[][]) => Promise<void>;
  onRejectQuestion: (requestID: string) => Promise<void>;
  onReplyPermission: (
    requestID: string,
    reply: 'once' | 'always' | 'reject',
  ) => Promise<void>;
}

interface QuestionDraft {
  selected: string[];
  customText: string;
}

function buildQuestionAnswer(
  draft: QuestionDraft | undefined,
  multiple?: boolean,
): string[] {
  if (!draft) return [];
  const custom = draft.customText.trim();
  if (multiple) {
    const combined = [...draft.selected];
    if (custom && !combined.includes(custom)) {
      combined.push(custom);
    }
    return combined;
  }
  if (custom) return [custom];
  return draft.selected.slice(0, 1);
}

export function InteractivePromptCard({
  questionRequest,
  permissionRequest,
  onReplyQuestion,
  onRejectQuestion,
  onReplyPermission,
}: InteractivePromptCardProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [drafts, setDrafts] = useState<Record<number, QuestionDraft>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setStepIndex(0);
    setDrafts({});
    setSubmitting(false);
  }, [questionRequest?.id, permissionRequest?.id]);

  const questions = questionRequest?.questions || [];
  const safeStep = Math.min(stepIndex, Math.max(0, questions.length - 1));
  const currentQuestion = questions[safeStep];

  const allAnswered = useMemo(() => {
    if (questions.length === 0) return false;
    return questions.every(
      (q, idx) => buildQuestionAnswer(drafts[idx], q.multiple).length > 0,
    );
  }, [questions, drafts]);

  if (permissionRequest) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.98 }}
        transition={{ duration: 0.18 }}
        className="mb-2.5 overflow-hidden rounded-3xl border border-amber-200 dark:border-amber-800/70 bg-white dark:bg-zinc-900 shadow-lg"
      >
        <div className="flex items-start gap-3 px-4 pt-3.5 pb-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <ShieldAlert className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                Izin Aksi
              </span>
              <span className="truncate font-mono text-xs text-zinc-500 dark:text-zinc-400">
                {permissionRequest.permission}
              </span>
            </div>
            <p className="mt-1.5 text-sm font-medium text-zinc-900 dark:text-zinc-100">
              AI meminta izin untuk melanjutkan tindakan berikut:
            </p>
            {permissionRequest.patterns.length > 0 && (
              <div className="mt-2 max-h-24 overflow-y-auto rounded-xl bg-zinc-100 dark:bg-zinc-800/80 px-3 py-2 font-mono text-xs text-zinc-700 dark:text-zinc-200 break-all space-y-1">
                {permissionRequest.patterns.map((pat, i) => (
                  <div key={i}>{pat}</div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/40 px-4 py-2.5">
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            disabled={submitting}
            onClick={async () => {
              setSubmitting(true);
              try {
                await onReplyPermission(permissionRequest.id, 'reject');
              } finally {
                setSubmitting(false);
              }
            }}
            className="min-h-[38px] rounded-full px-3.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
          >
            Tolak
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            disabled={submitting}
            onClick={async () => {
              setSubmitting(true);
              try {
                await onReplyPermission(permissionRequest.id, 'always');
              } finally {
                setSubmitting(false);
              }
            }}
            className="min-h-[38px] rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-700 disabled:opacity-50"
          >
            Selalu Izinkan
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            disabled={submitting}
            onClick={async () => {
              setSubmitting(true);
              try {
                await onReplyPermission(permissionRequest.id, 'once');
              } finally {
                setSubmitting(false);
              }
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-50"
          >
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            Izinkan Sekali
          </motion.button>
        </div>
      </motion.div>
    );
  }

  if (!questionRequest || !currentQuestion) return null;

  const currentDraft = drafts[safeStep] || { selected: [], customText: '' };
  const currentAnswers = buildQuestionAnswer(currentDraft, currentQuestion.multiple);
  const allowCustom = currentQuestion.custom !== false;
  const isLastStep = safeStep === questions.length - 1;

  const toggleOption = (label: string) => {
    setDrafts((prev) => {
      const existing = prev[safeStep] || { selected: [], customText: '' };
      if (currentQuestion.multiple) {
        const exists = existing.selected.includes(label);
        const nextSelected = exists
          ? existing.selected.filter((x) => x !== label)
          : [...existing.selected, label];
        return {
          ...prev,
          [safeStep]: { ...existing, selected: nextSelected },
        };
      }
      const nextSelected = existing.selected[0] === label ? [] : [label];
      return {
        ...prev,
        [safeStep]: { selected: nextSelected, customText: '' },
      };
    });
  };

  const handleSubmitAll = async () => {
    if (!allAnswered || submitting) return;
    setSubmitting(true);
    try {
      const formatted = questions.map((q, idx) =>
        buildQuestionAnswer(drafts[idx], q.multiple),
      );
      await onReplyQuestion(questionRequest.id, formatted);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.98 }}
      transition={{ duration: 0.18 }}
      className="mb-2.5 flex max-h-[58dvh] flex-col overflow-hidden rounded-3xl border border-zinc-200/90 dark:border-zinc-700/80 bg-white dark:bg-zinc-900 shadow-xl"
    >
      {/* Card Header */}
      <div className="flex items-center justify-between gap-2 border-b border-zinc-100 dark:border-zinc-800 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
            <HelpCircle className="h-4 w-4" />
          </div>
          {currentQuestion.header && (
            <span className="truncate rounded-full bg-zinc-100 dark:bg-zinc-800 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">
              {currentQuestion.header}
            </span>
          )}
          {questions.length > 1 && (
            <span className="shrink-0 text-[11px] font-medium text-zinc-400 tabular-nums">
              {safeStep + 1}/{questions.length}
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={submitting}
          onClick={async () => {
            setSubmitting(true);
            try {
              await onRejectQuestion(questionRequest.id);
            } finally {
              setSubmitting(false);
            }
          }}
          aria-label="Lewati pertanyaan"
          title="Lewati"
          className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-800 dark:hover:text-zinc-200 disabled:opacity-50"
        >
          <X className="h-3.5 w-3.5" />
          <span>Lewati</span>
        </button>
      </div>

      {/* Multi-question step pills */}
      {questions.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-zinc-100 dark:border-zinc-800/80 px-4 py-2">
          {questions.map((q, idx) => {
            const answered = buildQuestionAnswer(drafts[idx], q.multiple).length > 0;
            const active = idx === safeStep;
            return (
              <motion.button
                key={idx}
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={() => setStepIndex(idx)}
                className={`relative inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  active
                    ? 'text-white dark:text-zinc-900'
                    : answered
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="prompt-step-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-0 rounded-full bg-zinc-900 dark:bg-white"
                  />
                )}
                {answered && !active && <Check className="relative z-10 h-3 w-3" />}
                <span className="relative z-10">{q.header || `Pertanyaan ${idx + 1}`}</span>
              </motion.button>
            );
          })}
        </div>
      )}

      {/* Question Body */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-3">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={safeStep}
            initial={{ opacity: 0, x: 14 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -14 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-2.5"
          >
            <p className="text-[14.5px] font-semibold leading-snug text-zinc-900 dark:text-zinc-50">
              {currentQuestion.question}
            </p>

            {currentQuestion.multiple && (
              <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400">
                Bisa pilih lebih dari satu opsi
              </p>
            )}

            {currentQuestion.options.length > 0 && (
              <div className="space-y-1.5">
                {currentQuestion.options.map((opt, i) => {
                  const selected = currentDraft.selected.includes(opt.label);
                  const swatches = extractHexColors(`${opt.label} ${opt.description || ''}`);
                  return (
                    <motion.button
                      key={`${opt.label}-${i}`}
                      type="button"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.16, delay: Math.min(i * 0.025, 0.14) }}
                      whileTap={{ scale: 0.985 }}
                      disabled={submitting}
                      onClick={() => toggleOption(opt.label)}
                      className={`flex min-h-[46px] w-full items-start gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-colors ${
                        selected
                          ? 'border-zinc-900 dark:border-white bg-zinc-900/[0.04] dark:bg-white/[0.08] ring-1 ring-zinc-900 dark:ring-white'
                          : 'border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-950/60 hover:border-zinc-300 dark:hover:border-zinc-700'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center border transition-colors ${
                          currentQuestion.multiple ? 'rounded-md' : 'rounded-full'
                        } ${
                          selected
                            ? 'border-zinc-900 dark:border-white bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                            : 'border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-900'
                        }`}
                      >
                        <AnimatePresence initial={false}>
                          {selected && (
                            <motion.span
                              initial={{ scale: 0.4, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              exit={{ scale: 0.4, opacity: 0 }}
                              transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                              className="flex items-center justify-center"
                            >
                              <Check className="h-3 w-3 stroke-[3]" />
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="break-words text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
                          {opt.label}
                        </div>
                        {swatches.length > 0 && (
                          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                            {swatches.map((hex, sIdx) => (
                              <span
                                key={`${hex}-${sIdx}`}
                                className="inline-flex items-center gap-1 rounded-full border border-zinc-200/80 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-1 font-mono text-[11px] text-zinc-600 dark:text-zinc-300"
                              >
                                <span
                                  className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/15"
                                  style={{ backgroundColor: hex }}
                                />
                                {hex}
                              </span>
                            ))}
                          </div>
                        )}
                        {opt.description && (
                          <div className="mt-1 line-clamp-3 break-words text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                            {opt.description}
                          </div>
                        )}
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            )}

            {allowCustom && (
              <div className="pt-0.5">
                <input
                  type="text"
                  value={currentDraft.customText}
                  disabled={submitting}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDrafts((prev) => {
                      const existing = prev[safeStep] || { selected: [], customText: '' };
                      return {
                        ...prev,
                        [safeStep]: {
                          selected: currentQuestion.multiple
                            ? existing.selected
                            : val.trim()
                              ? []
                              : existing.selected,
                          customText: val,
                        },
                      };
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      if (!isLastStep && currentAnswers.length > 0) {
                        setStepIndex((s) => Math.min(questions.length - 1, s + 1));
                      } else if (allAnswered) {
                        void handleSubmitAll();
                      }
                    }
                  }}
                  placeholder="Atau ketik jawaban sendiri..."
                  className="h-10 w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-[#F4F4F5] dark:bg-zinc-950 px-3.5 text-[13.5px] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-400 dark:focus:border-zinc-600 focus:outline-none transition-colors"
                />
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between gap-2 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/40 px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          {questions.length > 1 && safeStep > 0 && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              disabled={submitting}
              onClick={() => setStepIndex((s) => Math.max(0, s - 1))}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-zinc-200/70 dark:bg-zinc-800 px-3 text-xs font-semibold text-zinc-700 dark:text-zinc-200"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Sebelumnya</span>
            </motion.button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!isLastStep ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              disabled={currentAnswers.length === 0 || submitting}
              onClick={() => setStepIndex((s) => Math.min(questions.length - 1, s + 1))}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-40"
            >
              <span>Lanjut</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </motion.button>
          ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              disabled={!allAnswered || submitting}
              onClick={() => void handleSubmitAll()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 shadow-xs disabled:opacity-40"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>Kirim Jawaban</span>
            </motion.button>
          )}
        </div>
      </div>
    </motion.div>
  );
}
