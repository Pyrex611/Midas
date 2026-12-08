import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { leadAPI, domainAPI, diagnosticsAPI, aiAPI, userAPI, getErrorMessage } from '../services/api';
import { useToast } from '../context/ToastContext';
import { Sheet } from '../components/common/Sheet';
import { GitHubPrPanel } from '../components/integrations/GitHubPrPanel';
import { Icons } from '../lib/icons';

interface SystemAlert {
  component: 'DATABASE' | 'AI' | 'MAILBOX';
  severity: 'error' | 'warning';
  title: string;
  message: string;
  actionLabel: string;
  actionPath: string;
}

type AgentConnectorType = 'claude' | 'chatgpt' | 'gemini' | 'cursor';

export const Home: React.FC = () => {
  const navigate = useNavigate();
  const { toast } = useToast();

  // Command Bar & Agent State
  const [commandInput, setCommandInput] = useState('');
  const [runningCommand, setRunningCommand] = useState(false);
  const [agentResponse, setAgentResponse] = useState<any>(null);

  // Gemini Voice Input + "Swipe Left to Review Input" 2.5s Pre-Dispatch State
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [transcribingVoice, setTranscribingVoice] = useState(false);
  const [pendingVoiceTranscript, setPendingVoiceTranscript] = useState<string | null>(null);
  const [swipeProgress, setSwipeProgress] = useState(0);
  const [dragOffsetX, setDragOffsetX] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoSubmitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressRafRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const swipeStartXRef = useRef<number | null>(null);

  // Connector Sheet & GitHub Auto-Integration Drawer
  const [connectorModalAgent, setConnectorModalAgent] = useState<AgentConnectorType | null>(null);
  const [githubDrawerOpen, setGithubDrawerOpen] = useState(false);
  const [githubFramework, setGithubFramework] = useState<'nextjs-app' | 'vite-react' | 'astro'>('nextjs-app');
  const [githubGoal, setGithubGoal] = useState('Add a Shadow-DOM newsletter signup modal and /blog archive');

  // Below-the-fold Telemetry & Blocklist State
  const [summary, setSummary] = useState<any>(null);
  const [blocklist, setBlocklist] = useState<any[]>([]);
  const [newBlock, setNewBlock] = useState('');
  const [systemAlerts, setSystemAlerts] = useState<SystemAlert[]>([]);

  const mcpOAuthUrl = 'https://midas.pyrexxai.com/mcp';

  const runSystemHealthChecks = async () => {
    const alerts: SystemAlert[] = [];
    try {
      try {
        const dbRes = await diagnosticsAPI.health();
        if (dbRes.data?.status !== 'healthy') {
          alerts.push({
            component: 'DATABASE',
            severity: 'error',
            title: 'PostgreSQL Database Connection Degraded',
            message: 'Database health check returned a non-healthy status. Writes may fail.',
            actionLabel: 'Open Operator Admin',
            actionPath: '/admin',
          });
        }
      } catch {
        alerts.push({
          component: 'DATABASE',
          severity: 'error',
          title: 'Database Unreachable',
          message: 'Unable to communicate with PostgreSQL. Check DATABASE_URL in Vercel.',
          actionLabel: 'Open Operator Admin',
          actionPath: '/admin',
        });
      }

      try {
        const aiRes = await aiAPI.diagnostics(true);
        if (aiRes.data?.status === 'ERROR') {
          alerts.push({
            component: 'AI',
            severity: 'warning',
            title: `AI Provider (${aiRes.data?.configuredProvider}) Needs Configuration`,
            message: aiRes.data?.errorDetail || 'Check AI API keys and model configuration in settings.',
            actionLabel: 'AI Provider Settings',
            actionPath: '/profile?tab=settings',
          });
        }
      } catch {}

      try {
        const domainsRes = await domainAPI.getAll();
        const domains = domainsRes.data || [];
        const activeCount = domains.filter((d: any) => d.status === 'active' && d.sendTestPassedAt).length;
        const pausedForHealth = domains.filter((d: any) => d.status === 'paused_health_risk').length;

        if (domains.length === 0) {
          alerts.push({
            component: 'MAILBOX',
            severity: 'warning',
            title: 'No Sending Domains Connected',
            message: 'Connect a domain or run a Zero-Setup Sandbox test inside Sending Domains.',
            actionLabel: 'Open Domains',
            actionPath: '/domains',
          });
        } else if (activeCount === 0) {
          alerts.push({
            component: 'MAILBOX',
            severity: 'error',
            title: 'Connected Domains Need Verification',
            message: 'None of your domains have passed their live send test yet.',
            actionLabel: 'Verify Domains',
            actionPath: '/domains',
          });
        } else if (pausedForHealth > 0) {
          alerts.push({
            component: 'MAILBOX',
            severity: 'error',
            title: `${pausedForHealth} Domain(s) Paused Due to Deliverability Risk`,
            message: 'Automated circuit breaker tripped due to bounce or spam complaint threshold.',
            actionLabel: 'Deliverability Command',
            actionPath: '/domains',
          });
        }
      } catch {}

      setSystemAlerts(alerts);
    } catch {}
  };

  const fetchDashboardSummary = async () => {
    try {
      const res = await userAPI.getDashboardSummary();
      setSummary(res.data);
    } catch {}
  };

  const fetchBlocklist = async () => {
    try {
      const res = await leadAPI.getBlocklist();
      setBlocklist(res.data || []);
    } catch {}
  };

  useEffect(() => {
    fetchDashboardSummary();
    fetchBlocklist();
    runSystemHealthChecks();

    return () => {
      if (recordIntervalRef.current) clearInterval(recordIntervalRef.current);
      if (autoSubmitTimerRef.current) clearTimeout(autoSubmitTimerRef.current);
      if (progressRafRef.current) clearInterval(progressRafRef.current);
    };
  }, []);

  const clearVoiceTimers = () => {
    if (autoSubmitTimerRef.current) clearTimeout(autoSubmitTimerRef.current);
    if (progressRafRef.current) clearInterval(progressRafRef.current);
    autoSubmitTimerRef.current = null;
    progressRafRef.current = null;
  };

  const handleRunAgentCommand = async (explicitText?: string, frameworkHint?: string) => {
    const query = (explicitText ?? commandInput).trim();
    if (!query || runningCommand) return;

    clearVoiceTimers();
    setPendingVoiceTranscript(null);
    setDragOffsetX(0);
    setRunningCommand(true);

    try {
      const res = await aiAPI.runAgentCommand({ message: query, frameworkHint });
      setAgentResponse(res.data);
      fetchDashboardSummary();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not process agent command'), 'Agent Error');
    } finally {
      setRunningCommand(false);
    }
  };

  const handleConfirmToolCall = async () => {
    if (!agentResponse?.requiresConfirmation || runningCommand) return;
    setRunningCommand(true);
    try {
      const res = await aiAPI.runAgentCommand({
        confirmToolCall: {
          name: agentResponse.requiresConfirmation.toolName,
          arguments: agentResponse.requiresConfirmation.arguments,
        },
      });
      setAgentResponse(res.data);
      toast.success('Action executed cleanly', 'Confirmed');
      fetchDashboardSummary();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Confirmed action failed'), 'Execution Error');
    } finally {
      setRunningCommand(false);
    }
  };

  const startPendingVoiceCountdown = (transcript: string) => {
    clearVoiceTimers();
    setPendingVoiceTranscript(transcript);
    setSwipeProgress(0);
    setDragOffsetX(0);

    const startedAt = Date.now();
    const durationMs = 2500;

    progressRafRef.current = setInterval(() => {
      const pct = Math.min(100, Math.round(((Date.now() - startedAt) / durationMs) * 100));
      setSwipeProgress(pct);
    }, 50);

    autoSubmitTimerRef.current = setTimeout(() => {
      clearVoiceTimers();
      setCommandInput(transcript);
      handleRunAgentCommand(transcript);
    }, durationMs);
  };

  const cancelVoiceAndReview = () => {
    clearVoiceTimers();
    if (pendingVoiceTranscript) {
      setCommandInput(pendingVoiceTranscript);
    }
    setPendingVoiceTranscript(null);
    setDragOffsetX(0);
    toast.info('Transcript loaded into box for review', 'Review Mode');
  };

  const toggleVoiceRecording = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      if (recordIntervalRef.current) clearInterval(recordIntervalRef.current);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return toast.warning('Microphone recording is not supported in this browser.', 'Voice Unavailable');
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const chosenType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const recorder = chosenType ? new MediaRecorder(stream, { mimeType: chosenType }) : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) return;

        setTranscribingVoice(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const raw = String(reader.result || '');
              resolve(raw.includes(',') ? raw.split(',')[1] : raw);
            };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });

          const res = await aiAPI.transcribeAudio(base64, blob.type || 'audio/webm');
          const transcript = String(res.data?.transcript || '').trim();
          if (!transcript) {
            toast.warning('No speech detected in audio clip', 'Try Again');
            return;
          }
          startPendingVoiceCountdown(transcript);
        } catch (err: any) {
          toast.error(getErrorMessage(err, 'Voice transcription failed'), 'Gemini Audio Error');
        } finally {
          setTranscribingVoice(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      recordIntervalRef.current = setInterval(() => {
        setRecordSeconds((s) => {
          if (s >= 59) {
            recorder.stop();
            setRecording(false);
            if (recordIntervalRef.current) clearInterval(recordIntervalRef.current);
            return 60;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      toast.error('Microphone permission denied', 'Audio Blocked');
    }
  };

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPattern = newBlock.trim().toLowerCase().replace(/^\*@?/, '').replace(/^@/, '');
    if (!cleanPattern) return;

    try {
      await leadAPI.addBlocklist(cleanPattern);
      toast.success(`Suppression rule added for "${cleanPattern}"`, 'Rule Created');
      setNewBlock('');
      await fetchBlocklist();
    } catch {
      toast.error('Failed to add suppression pattern', 'Error');
    }
  };

  const handleDeleteBlock = async (id: string) => {
    try {
      await leadAPI.deleteBlocklist(id);
      toast.info('Suppression rule deleted', 'Removed');
      await fetchBlocklist();
    } catch {
      toast.error('Could not delete pattern', 'Error');
    }
  };

  const kpiCards = [
    {
      label: 'Total Leads',
      value: summary?.leads?.total ?? '—',
      sub: `${summary?.leads?.verified ?? 0} verified contacts`,
      path: '/leads',
    },
    {
      label: 'Cold Campaigns',
      value: summary?.campaigns?.total ?? '—',
      sub: `${summary?.campaigns?.active ?? 0} active · ${summary?.campaigns?.queuedEmails ?? 0} queued`,
      path: '/campaigns',
    },
    {
      label: 'Cold Sends & Reply Rate',
      value: `${summary?.campaigns?.replyRate ?? 0}%`,
      sub: `${summary?.campaigns?.sentColdEmails ?? 0} sent · ${summary?.campaigns?.humanOpenRate ?? 0}% human opens`,
      path: '/inbox',
    },
    {
      label: 'Town Crier Audience',
      value: summary?.townCrier?.subscribersTotal ?? '—',
      sub: `+${summary?.townCrier?.netGrowth30d ?? 0} (30d) · ${summary?.townCrier?.recoveredSignups ?? 0} recovered`,
      path: '/town-crier',
    },
    {
      label: 'Newsletters & Gongs',
      value: summary?.townCrier?.gongsCount ?? '—',
      sub: `${summary?.townCrier?.broadcastsCount ?? 0} issues · ${summary?.townCrier?.newsletterEmailsSent ?? 0} sent`,
      path: '/town-crier',
    },
    {
      label: 'Domains & Mailboxes',
      value: `${summary?.infrastructure?.domainsActive ?? 0}/${summary?.infrastructure?.domainsTotal ?? 0}`,
      sub: `${summary?.infrastructure?.dailyCapacityUsed ?? 0}/${summary?.infrastructure?.dailyCapacityTotal ?? 0} daily slot used`,
      path: '/domains',
    },
    {
      label: 'Events, Hooks & Agents',
      value: summary?.automation?.eventsTracked ?? 0,
      sub: `${summary?.automation?.activeEventRules ?? 0} rules · ${summary?.automation?.connectedAgents ?? 0} OAuth agents`,
      path: '/profile?tab=apiKeys',
    },
    {
      label: `${summary?.plan?.tier || 'SCOUT'} Plan Usage`,
      value: `${summary?.plan?.emailsSentThisMonth ?? 0}`,
      sub: summary?.plan?.isAdmin ? 'Unlimited Superadmin' : `of ${(summary?.plan?.monthlyEmailLimit ?? 2000).toLocaleString()} monthly sends`,
      path: '/profile?tab=billing',
    },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
      {/* Compact Non-Blocking System Health Alerts */}
      {systemAlerts.length > 0 && (
        <div className="pt-4 space-y-2">
          {systemAlerts.map((alert, idx) => (
            <div
              key={idx}
              className={`px-4 py-2.5 rounded-2xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs ${
                alert.severity === 'error'
                  ? 'bg-rose-50 border-rose-300 text-rose-950'
                  : 'bg-amber-50 border-gold-500/45 text-amber-950'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded bg-white/80 border border-gold-500/30">
                  {alert.component}
                </span>
                <span className="font-bold">{alert.title}</span>
                <span className="hidden md:inline opacity-75">— {alert.message}</span>
              </div>
              <button
                type="button"
                onClick={() => navigate(alert.actionPath)}
                className="font-bold text-royal-800 hover:underline whitespace-nowrap"
              >
                {alert.actionLabel} &rarr;
              </button>
            </div>
          ))}
        </div>
      )}

      {/* ABOVE THE FOLD: CENTERED HERO AI WORKSPACE PANEL */}
      <section className="min-h-[calc(100vh-115px)] flex flex-col items-center justify-center py-8 space-y-6">
        <div className="w-full max-w-3xl space-y-5">
          <div className="text-center space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white border border-gold-500/45 text-[11px] font-bold text-royal-800 shadow-2xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>MIDAS Autonomous Command · Powered by Your Internal Anti-Slop Ops Skills</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-black text-royal-950 tracking-tight">
              Command your email &amp; audience ops.
            </h1>
            <p className="text-xs sm:text-sm text-thistle-500 max-w-xl mx-auto">
              Type or speak to create newsletter channels, check campaign health, run sandbox tests, or auto-integrate MIDAS into your GitHub repo.
            </p>
          </div>

          {/* GitHub Auto-Integration Spotlight Banner */}
          <div className="p-4 rounded-2xl bg-royal-950 text-white border border-gold-500/50 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-royal-800 border border-gold-400/40 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5 fill-gold-300" viewBox="0 0 24 24">
                  <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
                </svg>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black text-white">GitHub Auto-Integration</span>
                  <span className="px-2 py-0.2 rounded-full text-[9px] font-black uppercase bg-gold-400 text-royal-950">
                    Gemini Code Studio
                  </span>
                </div>
                <p className="text-[11px] text-thistle-300 mt-0.5">
                  Auto-generate Next.js / React / Astro Shadow-DOM forms, `/blog` pages &amp; event hooks directly for your codebase.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setGithubDrawerOpen(true)}
              className="px-4 py-2 rounded-xl bg-white hover:bg-thistle-100 text-royal-950 text-xs font-black whitespace-nowrap shrink-0"
            >
              Auto-Integrate Repo &rarr;
            </button>
          </div>

          {/* Swipe-Left-to-Review Pre-Dispatch Voice Pill */}
          {pendingVoiceTranscript && (
            <div
              onTouchStart={(e) => {
                swipeStartXRef.current = e.touches[0].clientX;
              }}
              onTouchMove={(e) => {
                if (swipeStartXRef.current === null) return;
                const delta = e.touches[0].clientX - swipeStartXRef.current;
                if (delta < 0) setDragOffsetX(delta);
              }}
              onTouchEnd={() => {
                if (dragOffsetX < -45) cancelVoiceAndReview();
                swipeStartXRef.current = null;
                setDragOffsetX(0);
              }}
              onPointerDown={(e) => {
                swipeStartXRef.current = e.clientX;
              }}
              onPointerMove={(e) => {
                if (swipeStartXRef.current === null) return;
                const delta = e.clientX - swipeStartXRef.current;
                if (delta < 0) setDragOffsetX(delta);
              }}
              onPointerUp={() => {
                if (dragOffsetX < -45) cancelVoiceAndReview();
                swipeStartXRef.current = null;
                setDragOffsetX(0);
              }}
              onWheel={(e) => {
                if (e.deltaX > 25 || e.deltaX < -25) cancelVoiceAndReview();
              }}
              style={{ transform: `translateX(${Math.max(-90, dragOffsetX)}px)` }}
              className="p-4 rounded-2xl bg-royal-700 text-white border border-gold-400/70 shadow-2xl space-y-2.5 cursor-grab select-none transition-transform"
            >
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="font-black text-gold-300 flex items-center gap-2">
                  <span>Sending voice command...</span>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={cancelVoiceAndReview}
                    className="px-3 py-1 rounded-lg bg-white text-royal-950 font-black text-[11px]"
                  >
                    &larr; Swipe Left / Review
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRunAgentCommand(pendingVoiceTranscript)}
                    className="px-3 py-1 rounded-lg bg-royal-950 border border-gold-400/60 text-gold-300 font-bold text-[11px]"
                  >
                    Send Now
                  </button>
                </div>
              </div>
              <p className="text-xs bg-royal-950/60 px-3 py-2 rounded-xl font-medium italic">
                &ldquo;{pendingVoiceTranscript}&rdquo;
              </p>
              <div className="w-full h-1.5 bg-royal-950 rounded-full overflow-hidden">
                <div style={{ width: `${swipeProgress}%` }} className="h-full bg-gold-400 transition-all duration-75" />
              </div>
            </div>
          )}

          {/* Main Centered AI Input Box */}
          <div className="bg-white rounded-[26px] border-2 border-gold-500/45 shadow-2xl p-4 sm:p-5 space-y-3">
            <textarea
              rows={3}
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey || !e.shiftKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleRunAgentCommand();
                }
              }}
              placeholder="Ask MIDAS to create a newsletter channel, check campaign health, send a Sandbox test, or integrate a blog into your GitHub repo..."
              className="w-full p-2 text-sm text-royal-950 placeholder-thistle-500 bg-transparent focus:outline-none resize-none leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gold-500/30">
              {/* Native Gemini Mic Button + AI Agent Connector Icons */}
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={toggleVoiceRecording}
                  disabled={transcribingVoice}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                    recording
                      ? 'bg-rose-600 text-white border-rose-700 animate-pulse'
                      : 'bg-thistle-50 hover:bg-thistle-100 text-royal-800 border-gold-500/40'
                  }`}
                  title="Speak voice command (transcribed by Gemini AI Studio)"
                >
                  <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                    <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a1 1 0 1 0-2 0 3 3 0 0 1-6 0 1 1 0 1 0-2 0 5 5 0 0 0 4 4.9V19H8a1 1 0 1 0 0 2h8a1 1 0 1 0 0-2h-3v-3.1A5 5 0 0 0 17 11z" />
                  </svg>
                  <span>
                    {transcribingVoice ? 'Transcribing...' : recording ? `Listening (${recordSeconds}s) · Stop` : 'Speak'}
                  </span>
                </button>

                <span className="text-[10px] font-bold uppercase tracking-wider text-thistle-500 hidden sm:inline ml-1">
                  Connect:
                </span>

                {/* Claude, ChatGPT, Gemini, Cursor Quick Launchers */}
                {[
                  { id: 'claude' as const, label: 'Claude', mark: '✦' },
                  { id: 'chatgpt' as const, label: 'ChatGPT', mark: '◎' },
                  { id: 'gemini' as const, label: 'Gemini', mark: '✧' },
                  { id: 'cursor' as const, label: 'Cursor', mark: '⌘' },
                ].map((agent) => (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => setConnectorModalAgent(agent.id)}
                    className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-thistle-50 border border-gold-500/35 text-[11px] font-bold text-royal-950 glow-gold-hover flex items-center gap-1"
                    title={`Connect ${agent.label} via MIDAS OAuth MCP`}
                  >
                    <span className="text-gold-600">{agent.mark}</span>
                    <span>{agent.label}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={runningCommand || !commandInput.trim()}
                onClick={() => handleRunAgentCommand()}
                className="px-5 py-2 btn-royal rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <Icons.Sparkles className="text-gold-300" />
                <span>{runningCommand ? 'Executing...' : 'Run Command'}</span>
              </button>
            </div>
          </div>

          {/* Quick-Start Prompt Chips */}
          <div className="flex flex-wrap justify-center gap-2 text-[11px]">
            {[
              'Check my campaign health and active senders',
              'Create a weekly newsletter channel called Founder Notes',
              'Send a Sandbox test email to my inbox',
              'Auto-integrate newsletter modal + blog into my Next.js GitHub repo',
            ].map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  setCommandInput(chip);
                  handleRunAgentCommand(chip);
                }}
                className="px-3 py-1.5 rounded-full bg-white hover:bg-thistle-100 border border-gold-500/35 text-royal-800 font-semibold transition-colors shadow-2xs"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Agent Response / Confirmation / GitHub File Preview Card */}
          {agentResponse && (
            <div className="bg-white rounded-2xl border border-gold-500/45 p-5 shadow-lg space-y-4 text-xs animate-in fade-in duration-150">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-royal-700">
                    MIDAS Agent {agentResponse.executedTool ? `· ${agentResponse.executedTool}` : ''}
                  </span>
                  <p className="text-sm font-medium text-royal-950 leading-relaxed">{agentResponse.reply}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setAgentResponse(null)}
                  className="text-thistle-500 hover:text-royal-950 p-1"
                >
                  <Icons.Close />
                </button>
              </div>

              {agentResponse.requiresConfirmation && (
                <div className="p-4 rounded-xl bg-amber-50 border border-gold-500/50 space-y-3">
                  <p className="font-bold text-amber-950">{agentResponse.requiresConfirmation.summary}</p>
                  <pre className="p-2.5 bg-white border border-gold-500/30 rounded-lg font-mono text-[11px] overflow-x-auto">
                    {JSON.stringify(agentResponse.requiresConfirmation.arguments, null, 2)}
                  </pre>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setAgentResponse(null)}
                      className="px-3 py-1.5 text-thistle-500 font-bold"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={runningCommand}
                      onClick={handleConfirmToolCall}
                      className="px-4 py-1.5 btn-royal rounded-xl font-bold"
                    >
                      {runningCommand ? 'Running...' : 'Confirm & Execute'}
                    </button>
                  </div>
                </div>
              )}

              {agentResponse.toolOutput && (
                <pre className="p-3 bg-royal-950 text-thistle-100 rounded-xl font-mono text-[11px] overflow-x-auto max-h-60">
                  {JSON.stringify(agentResponse.toolOutput, null, 2)}
                </pre>
              )}

              {agentResponse.githubAutoIntegrationPreview && (
                <div className="space-y-3 pt-2 border-t border-gold-500/30">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="font-bold text-royal-950">
                      Generated Framework Files ({agentResponse.githubAutoIntegrationPreview.framework})
                    </span>
                    <span className="text-[11px] font-semibold text-royal-700 bg-thistle-100 px-2.5 py-0.5 rounded-lg border border-gold-500/30">
                      {agentResponse.githubAutoIntegrationPreview.upgradeNote}
                    </span>
                  </div>
                  {(agentResponse.githubAutoIntegrationPreview.files || []).map((f: any, idx: number) => (
                    <div key={idx} className="rounded-xl border border-gold-500/40 bg-royal-950 overflow-hidden">
                      <div className="px-3.5 py-2 bg-royal-800/70 border-b border-gold-500/30 flex justify-between items-center text-[11px] font-mono text-gold-300">
                        <span>{f.path}</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(f.code);
                            toast.success(`Copied ${f.path}`, 'Copied');
                          }}
                          className="text-white hover:underline font-bold"
                        >
                          Copy File
                        </button>
                      </div>
                      <pre className="p-3 text-thistle-100 font-mono text-[11px] overflow-x-auto max-h-56">{f.code}</pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="pt-4 text-[11px] font-bold text-thistle-500 flex items-center gap-2">
          <span>Scroll down for live platform KPIs &amp; suppression controls &darr;</span>
        </div>
      </section>

      {/* BELOW THE FOLD: CROSS-ENGINE KPI TELEMETRY GRID (8 CARDS) & BLOCKLIST */}
      <section className="py-10 border-t border-gold-500/40 space-y-8">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <h2 className="text-xl font-black text-royal-950 tracking-tight">Workspace Operations Telemetry</h2>
            <p className="text-xs text-thistle-500">Live snapshot across Cold Outbound, Town Crier, Domains, Events &amp; Plan Quotas.</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => navigate('/leads')}
              className="px-4 py-2 bg-white hover:bg-thistle-100 border border-gold-500/40 text-royal-800 rounded-xl text-xs font-bold"
            >
              Upload Leads (CSV/XLSX)
            </button>
            <button
              type="button"
              onClick={() => navigate('/campaigns')}
              className="px-4 py-2 btn-royal rounded-xl text-xs font-bold"
            >
              Open Sequences &rarr;
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {kpiCards.map((card) => (
            <button
              key={card.label}
              type="button"
              onClick={() => navigate(card.path)}
              className="p-5 rounded-2xl card-midas text-left space-y-1 group"
            >
              <p className="text-[10px] font-bold uppercase tracking-wider text-thistle-500 group-hover:text-royal-800">
                {card.label}
              </p>
              <p className="text-2xl font-black text-royal-950">{card.value}</p>
              <p className="text-[11px] text-thistle-500">{card.sub}</p>
            </button>
          ))}
        </div>

        {/* Global Suppression Blocklist */}
        <div className="rounded-2xl card-midas p-6 space-y-4">
          <div className="pb-3 border-b border-gold-500/35">
            <h3 className="text-base font-black text-royal-950 tracking-tight">Global Suppression Rules (Blocklist)</h3>
            <p className="text-xs text-thistle-500 mt-0.5">
              Emails or domains matching these patterns are discarded automatically across CSV/Excel ingestion and public signups.
            </p>
          </div>

          <form onSubmit={handleAddBlock} className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={newBlock}
              onChange={(e) => setNewBlock(e.target.value)}
              placeholder="e.g. competitor.com, agency.io, or ceo@target.com"
              className="flex-1 px-4 py-2 bg-thistle-50 border border-gold-500/35 rounded-xl text-xs font-mono text-royal-950 focus:outline-none focus:border-gold-500"
              required
            />
            <button
              type="submit"
              className="px-5 py-2 btn-royal rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Icons.Plus className="text-gold-300" />
              <span>Add Suppression Rule</span>
            </button>
          </form>

          <div className="pt-2">
            {blocklist.length === 0 ? (
              <p className="py-6 text-center text-xs text-thistle-500 italic bg-thistle-50 rounded-xl border border-gold-500/30">
                No active suppression patterns configured.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                {blocklist.map((b) => (
                  <div
                    key={b.id}
                    className="p-3 bg-thistle-50/70 border border-gold-500/35 rounded-xl flex items-center justify-between text-xs glow-gold-hover"
                  >
                    <span className="font-mono font-bold text-royal-950">{b.pattern}</span>
                    <button
                      type="button"
                      onClick={() => handleDeleteBlock(b.id)}
                      className="text-thistle-500 hover:text-rose-600 font-bold p-1 text-[11px]"
                      title="Delete rule"
                    >
                      <Icons.Trash />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* AI Connector Sheet */}
      <Sheet
        isOpen={Boolean(connectorModalAgent)}
        onClose={() => setConnectorModalAgent(null)}
        title={`Connect ${connectorModalAgent?.toUpperCase() || ''} via MIDAS OAuth 2.1 MCP`}
        description="Paste our OAuth-enabled Remote MCP endpoint into your AI assistant to sign in directly without managing API keys."
        width="lg"
      >
        <div className="space-y-4 text-xs">
          <div className="p-4 bg-thistle-50 border border-gold-500/40 rounded-2xl space-y-2">
            <span className="text-[10px] font-black uppercase text-royal-700">1. OAuth Remote MCP URL (Claude / ChatGPT / Gemini)</span>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={mcpOAuthUrl}
                className="flex-1 px-3 py-2 bg-white border border-gold-500/40 rounded-xl font-mono font-bold text-royal-950 select-all"
              />
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(mcpOAuthUrl);
                  toast.success('Copied OAuth MCP URL', 'Copied');
                }}
                className="px-4 py-2 btn-royal rounded-xl font-bold"
              >
                Copy URL
              </button>
            </div>
            <p className="text-[11px] text-thistle-500">
              Add as a Custom Connector in Claude / ChatGPT / Gemini — clicking Connect opens MIDAS OAuth Consent where you approve via Email/OTP/Password or GitHub.
            </p>
          </div>

          <div className="rounded-2xl border border-gold-500/45 bg-royal-950 p-4 text-thistle-100 font-mono text-[11px] space-y-2">
            <span className="text-[10px] uppercase text-gold-300 font-bold block">2. Local IDE Stdio Bridge (Cursor / Claude Code / Gemini CLI)</span>
            <pre className="overflow-x-auto">{JSON.stringify(
              {
                mcpServers: {
                  midas: {
                    command: 'npx',
                    args: ['-y', '@midas-aem/client', 'mcp'],
                    env: { MIDAS_API_KEY: 'midas_live_YOUR_KEY', MIDAS_BASE_URL: 'https://midas.pyrexxai.com' },
                  },
                },
              },
              null,
              2
            )}</pre>
          </div>
        </div>
      </Sheet>

      {/* GitHub Auto-Integration Drawer */}
      <Sheet
        isOpen={githubDrawerOpen}
        onClose={() => setGithubDrawerOpen(false)}
        title="GitHub Auto-Integration (Gemini Code Studio)"
        description="Generate framework-exact Shadow-DOM forms, Next.js proxies & /blog pages — or open a Pull Request directly."
        width="xl"
      >
        <div className="space-y-6 text-xs">
          <GitHubPrPanel defaultPreset="blog_with_newsletter" defaultGoal={githubGoal} />
          <div className="pt-4 border-t border-gold-500/35 space-y-3">
            <p className="font-bold text-royal-800 uppercase text-[10px]">Or Preview Framework Files Locally Without Connecting GitHub</p>
          <div>
            <label className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Target Framework</label>
            <select
              value={githubFramework}
              onChange={(e) => setGithubFramework(e.target.value as any)}
              className="w-full px-3.5 py-2 bg-thistle-50 border border-gold-500/40 rounded-xl font-bold text-royal-950"
            >
              <option value="nextjs-app">Next.js App Router</option>
              <option value="vite-react">Vite + React</option>
              <option value="astro">Astro / Static HTML</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">What Should Be Integrated?</label>
            <textarea
              rows={3}
              value={githubGoal}
              onChange={(e) => setGithubGoal(e.target.value)}
              className="w-full p-3 bg-thistle-50 border border-gold-500/40 rounded-xl"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-gold-500/35">
            <button type="button" onClick={() => setGithubDrawerOpen(false)} className="px-4 py-2 font-bold text-thistle-500">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                setGithubDrawerOpen(false);
                const msg = `Auto-integrate into my ${githubFramework} GitHub repo: ${githubGoal}`;
                setCommandInput(msg);
                handleRunAgentCommand(msg, githubFramework);
              }}
              className="px-5 py-2 btn-royal rounded-xl font-bold"
            >
              Generate Repo Integration Files &rarr;
            </button>
          </div>
          </div>
        </div>
      </Sheet>
    </div>
  );
};