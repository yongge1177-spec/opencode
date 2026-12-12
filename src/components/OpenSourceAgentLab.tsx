import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Bot, Check, Cpu, GitGraph, Layers, Play, RefreshCw, Sparkles, Terminal, X, Zap } from 'lucide-react';

interface OpenSourceAgentLabProps {
  open: boolean;
  onClose: () => void;
}

interface AgentFramework {
  id: string;
  name: string;
  package: string;
  description: string;
  icon: typeof Bot;
  accent: string;
  badge: string;
  samplePrompt: string;
}

const FRAMEWORKS: AgentFramework[] = [
  {
    id: 'vercel-ai',
    name: 'Vercel AI SDK',
    package: 'ai',
    description: 'Universal streaming UI primitives and multi-step agent execution loops for modern web applications.',
    icon: Zap,
    accent: 'text-sky-500 bg-sky-500/10 border-sky-500/30',
    badge: 'Streaming & Tool Calls',
    samplePrompt: 'Analyze project codebase and generate a responsive Tailwind landing page.',
  },
  {
    id: 'mastra',
    name: 'Mastra AI',
    package: 'mastra',
    description: 'Full-stack TypeScript AI agent framework with built-in RAG pipelines, workflows, and persistent memory.',
    icon: Cpu,
    accent: 'text-violet-500 bg-violet-500/10 border-violet-500/30',
    badge: 'Workflows & RAG',
    samplePrompt: 'Execute multi-step data ingestion pipeline and index vector embeddings.',
  },
  {
    id: 'langgraph',
    name: 'LangGraph.js',
    package: '@langchain/langgraph',
    description: 'Stateful, cyclic graph-based multi-actor agent orchestration and deterministic execution control.',
    icon: GitGraph,
    accent: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/30',
    badge: 'Multi-Agent Graphs',
    samplePrompt: 'Coordinate Product Planner, System Architect, and Code Reviewer in a cyclic graph loop.',
  },
];

export function OpenSourceAgentLab({ open, onClose }: OpenSourceAgentLabProps) {
  const [selectedFramework, setSelectedFramework] = useState<AgentFramework>(FRAMEWORKS[0]);
  const [isRunning, setIsRunning] = useState(false);
  const [logs, setLogs] = useState<Array<{ id: string; text: string; type: 'info' | 'success' | 'agent' }>>([
    { id: 'l-1', text: 'Open-source agent sandbox initialized successfully.', type: 'info' },
    { id: 'l-2', text: 'Loaded frameworks: Vercel AI SDK, Mastra, LangGraph.js.', type: 'success' },
  ]);

  const handleRunSimulation = () => {
    setIsRunning(true);
    setLogs((prev) => [
      { id: `l-${Date.now()}-1`, text: `Starting agent loop using ${selectedFramework.name} (${selectedFramework.package})...`, type: 'info' },
      ...prev,
    ]);

    setTimeout(() => {
      setLogs((prev) => [
        { id: `l-${Date.now()}-2`, text: `[${selectedFramework.name}] Tool execution & prompt pipeline processed successfully.`, type: 'success' },
        ...prev,
      ]);
      setIsRunning(false);
    }, 1500);
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6"
          role="dialog"
          aria-modal="true"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/60 backdrop-blur-md"
          />

          <motion.div
            initial={{ scale: 0.95, opacity: 0, y: 20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 20 }}
            transition={{ type: 'spring', stiffness: 340, damping: 28 }}
            className="relative z-10 flex h-[90dvh] w-full max-w-5xl flex-col rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white/95 dark:bg-[#0D121D]/95 backdrop-blur-2xl text-zinc-900 dark:text-zinc-100 shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800/80 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
                  <Bot className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-zinc-900 dark:text-white">Open-Source AI Agent Lab</h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Explore &amp; simulate Vercel AI SDK, Mastra, and LangGraph.js agents
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors"
                aria-label="Tutup"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Content Body */}
            <div className="grid flex-1 grid-cols-1 md:grid-cols-12 overflow-hidden">
              {/* Left Column: Framework Selection (5 cols) */}
              <div className="col-span-1 md:col-span-5 flex flex-col border-r border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 p-4 space-y-3 overflow-y-auto">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 px-1">
                  Pilih Framework Agent ({FRAMEWORKS.length})
                </span>

                <div className="space-y-2.5">
                  {FRAMEWORKS.map((fw) => {
                    const isSelected = selectedFramework.id === fw.id;
                    const Icon = fw.icon;
                    return (
                      <button
                        key={fw.id}
                        type="button"
                        onClick={() => setSelectedFramework(fw)}
                        className={`flex w-full flex-col rounded-2xl border p-4 text-left transition-all ${
                          isSelected
                            ? 'border-sky-500/60 bg-sky-50/60 dark:bg-sky-950/30 shadow-sm'
                            : 'border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div className={`flex h-8 w-8 items-center justify-center rounded-xl border ${fw.accent}`}>
                              <Icon className="h-4 w-4" />
                            </div>
                            <h3 className="text-sm font-bold text-zinc-900 dark:text-white">{fw.name}</h3>
                          </div>
                          <span className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2.5 py-0.5 text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
                            {fw.package}
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2">
                          {fw.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Column: Execution & Terminal Simulation (7 cols) */}
              <div className="col-span-1 md:col-span-7 flex flex-col bg-white dark:bg-[#0D121D] p-6 space-y-4 overflow-y-auto">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${selectedFramework.accent}`}>
                      {selectedFramework.badge}
                    </span>
                    <span className="text-xs font-mono text-zinc-400">npm i {selectedFramework.package}</span>
                  </div>
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={handleRunSimulation}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white shadow-md transition-colors"
                  >
                    {isRunning ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                    Jalankan Simulasi Agent
                  </button>
                </div>

                <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-4 space-y-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Contoh Task / Prompt Agent
                  </span>
                  <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    &ldquo;{selectedFramework.samplePrompt}&rdquo;
                  </p>
                </div>

                {/* Simulated Terminal Console */}
                <div className="flex-1 flex flex-col rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-zinc-100 font-mono text-xs overflow-hidden min-h-[260px]">
                  <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 bg-zinc-900/80">
                    <div className="flex items-center gap-2">
                      <Terminal className="h-3.5 w-3.5 text-sky-400" />
                      <span className="text-zinc-400">agent-runtime-stream.log</span>
                    </div>
                    <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  </div>

                  <div className="flex-1 p-4 space-y-2 overflow-y-auto">
                    {logs.map((log) => (
                      <div key={log.id} className="flex items-start gap-2">
                        <span className="text-zinc-500 select-none">&gt;</span>
                        <span
                          className={
                            log.type === 'success'
                              ? 'text-emerald-400'
                              : log.type === 'agent'
                                ? 'text-sky-400'
                                : 'text-zinc-300'
                          }
                        >
                          {log.text}
                        </span>
                      </div>
                    ))}
                    {isRunning && (
                      <div className="flex items-center gap-2 text-sky-400 animate-pulse">
                        <span className="select-none">&gt;</span>
                        <span>[Executing agent plan &amp; tool calls...]</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
