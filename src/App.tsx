import { useEffect, useState } from 'react';
import { useOllama, usePersistent } from './store';
import { ChatView } from './views/ChatView';
import { ModelsView } from './views/ModelsView';
import { DiscoverView } from './views/DiscoverView';
import { useDownloads } from './downloads';
import { DeveloperView, developerFocus } from './views/DeveloperView';
import { AgentsView } from './views/AgentsView';
import { AudioLines, Bot, CalendarClock, Code, DatabaseBackup, Folder, FolderOpen, House, ImageIcon, MessageSquare, PanelLeftClose, PanelLeftOpen, Plug, Settings, Telescope, Workflow } from './components/icons';
import { WorkspaceView } from './views/WorkspaceView';
import { SchedulerView } from './views/SchedulerView';
import { ImagesView } from './views/ImagesView';
import { TranscribeView } from './views/TranscribeView';
import { useIsRecording } from './recorder';
import { startTranscripts, useTranscribing } from './transcripts';
import { UpdatesView } from './views/UpdatesView';
import { BackupView } from './views/BackupView';
import { HomeView } from './views/HomeView';
import { ProjectsView } from './views/ProjectsView';
import { ConnectionsView } from './views/ConnectionsView';
import { CodeView } from './views/CodeView';
import { useAnyCodeRunning } from './code/runner';
import { startMcp } from './mcp';
import { startMcpServer } from './mcpServer';
import { startScheduler, useScheduler } from './scheduler';
import { start as startImages } from './images';
import { chatController, openChatRequest, streaming } from './session';
import { ContextMenuProvider } from './components/ContextMenu';
import { Logo } from './components/Logo';
import { isElectron, isMac } from './platform';
import { UpdateButton } from './components/UpdateButton';
import { ProfileButton } from './components/ProfileButton';
import { LightboxHost } from './components/Lightbox';
import { LockScreen } from './components/LockScreen';
import { Tutorial } from './components/Tutorial';
import { host, type ProfileInfo } from './host';
import { syncProfile } from './profile';
import { startUpdateChecks } from './updates';

type View = 'home' | 'chat' | 'code' | 'projects' | 'orchestrator' | 'scheduler' | 'agents' | 'connections' | 'images' | 'transcribe' | 'models' | 'discover' | 'developer' | 'updates' | 'backup';

const NAV: { id: View; label: string; icon: typeof MessageSquare }[] = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'code', label: 'Code', icon: Code },
  { id: 'projects', label: 'Projects', icon: Folder },
  { id: 'orchestrator', label: 'Orchestrator', icon: Workflow },
  { id: 'scheduler', label: 'Scheduler', icon: CalendarClock },
  { id: 'agents', label: 'Agents & Skills', icon: Bot },
  { id: 'connections', label: 'Connections', icon: Plug },
  { id: 'images', label: 'Images', icon: ImageIcon },
  { id: 'transcribe', label: 'Transcribe', icon: AudioLines },
  { id: 'backup', label: 'Backup', icon: DatabaseBackup },
  { id: 'developer', label: 'Options', icon: Settings },
  { id: 'models', label: 'My Models', icon: FolderOpen },
  { id: 'discover', label: 'Discover', icon: Telescope },
];


/** Opens the app, or the lock screen first when this window's profile has a password. */
export default function App() {
  const [gate, setGate] = useState<{ profile: ProfileInfo; locked: boolean } | null>(null);
  const [ready, setReady] = useState(!host());
  useEffect(() => {
    host()?.profiles.current().then((p) => {
      setGate({ profile: p, locked: p.locked });
      setReady(true);
    }).catch(() => setReady(true));
  }, []);
  if (!ready) return null;
  if (gate?.locked) return <LockScreen profile={gate.profile} onUnlocked={() => setGate({ ...gate, locked: false })} />;
  return <Main />;
}

function Main() {
  // Penumbra always opens on Home, except right after a restore, which reloads to show what came back.
  const [view, setView] = useState<View>(() => {
    try {
      return sessionStorage.getItem('ollama-gui.restoreReport') ? 'backup' : 'home';
    } catch {
      return 'home';
    }
  });
  const ollama = useOllama();
  const dl = useDownloads(ollama.refresh);
  const [showBanner, setShowBanner] = useState(true);
  const [pendingModel, setPendingModel] = useState<string | null>(null);
  const [pendingAgent, setPendingAgent] = useState<string | null>(null);
  const chatWith = (model: string) => {
    setPendingModel(model);
    setView('chat');
  };
  const chatWithAgent = (agentId: string) => {
    setPendingAgent(agentId);
    setView('chat');
  };
  const pulling = Object.values(dl.downloads).some((d) => d.state === 'downloading');
  const running = !!streaming.use();
  const codeRunning = useAnyCodeRunning();
  const transcribing = useTranscribing();
  const recording = useIsRecording();
  useEffect(startUpdateChecks, []);
  useEffect(startScheduler, []);
  useEffect(startImages, []);
  useEffect(() => {
    startTranscripts();
  }, []);
  useEffect(startMcp, []);
  useEffect(startMcpServer, []);
  useEffect(() => {
    syncProfile();
  }, []);
  const scheduler = useScheduler();
  // The tab bar shows just icons, or icons with their names.
  const [railOpen, setRailOpen] = usePersistent('ollama-gui.railOpen', false);
  const openChat = (convId: string) => {
    chatController.current?.openChat(convId);
    setView('chat');
  };
  // A notification (or the scheduler) asked to show a chat.
  const chatRequest = openChatRequest.use();
  useEffect(() => {
    if (!chatRequest) return;
    openChat(chatRequest);
    openChatRequest.set(null);
  }, [chatRequest]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <ContextMenuProvider>
    <div className={`app ${isElectron && isMac ? 'mac-inset' : ''}`} style={{ '--rail-w': railOpen ? '196px' : '60px' } as React.CSSProperties}>
      <nav className={`rail ${railOpen ? 'wide' : ''}`}>
        <div className="rail-top">
          <div className="rail-logo" title="Penumbra"><Logo size={24} />{railOpen && <b className="rail-name">Penumbra</b>}</div>
          <button className="rail-toggle" onClick={() => setRailOpen(!railOpen)} title={railOpen ? 'Collapse the tab bar' : 'Show tab names'} aria-label={railOpen ? 'Collapse the tab bar' : 'Show tab names'} aria-expanded={railOpen}>
            {railOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </button>
        </div>
        {NAV.map(({ id, label, icon: Icon }) => (
          <button key={id} className={`rail-btn ${view === id ? 'active' : ''}`} onClick={() => setView(id)} title={label}>
            <Icon size={19} />
            {railOpen && <span className="rail-label">{label}</span>}
            {id === 'discover' && pulling && <span className="rail-dot" />}
            {id === 'chat' && running && view !== 'chat' && <span className="rail-dot" />}
            {id === 'code' && codeRunning && view !== 'code' && <span className="rail-dot" />}
            {id === 'transcribe' && recording && <span className="rail-dot rec" title="Recording" />}
            {id === 'transcribe' && transcribing && !recording && view !== 'transcribe' && <span className="rail-dot" />}
            {id === 'scheduler' && scheduler.running && view !== 'scheduler' && <span className="rail-dot" />}
          </button>
        ))}
        <span className="flex" />
        <UpdateButton active={view === 'updates'} onOpen={() => setView('updates')} wide={railOpen} />
        <ProfileButton wide={railOpen} />
        <div className="rail-status-row" title={ollama.connected ? `Ollama v${ollama.version}` : 'Ollama not reachable'}>
          <div className={`rail-status ${ollama.connected ? 'on' : ollama.connected === false ? 'off' : ''}`} />
          {railOpen && <span className="rail-label small">{ollama.connected ? `Ollama ${ollama.version}` : ollama.connected === false ? 'Ollama not reachable' : 'Connecting…'}</span>}
        </div>
      </nav>

      <div className="content">
        {ollama.connected === false && showBanner && (
          <div className="banner error top">
            Can't reach the Ollama server. Is it running? Check the URL in <button className="link" onClick={() => setView('developer')}>Options</button>.
            <button className="link" onClick={() => setShowBanner(false)}>Dismiss</button>
          </div>
        )}
        <div className="content-inner">
          {/* The chat stays mounted on other tabs, so replies and orchestrator runs keep streaming. */}
          <div className="view-host" style={{ display: view === 'chat' ? 'contents' : 'none' }}>
            <ChatView
              ollama={ollama}
              pendingModel={pendingModel}
              pendingAgent={pendingAgent}
              onPendingHandled={() => { setPendingModel(null); setPendingAgent(null); }}
              onManageAgents={() => setView('agents')}
              onInternetSettings={() => { developerFocus.section = 'internet-access'; setView('developer'); }}
            />
          </div>
          {/* Code stays mounted too, so an agent keeps working while you look at another tab. */}
          <div className="view-host" style={{ display: view === 'code' ? 'contents' : 'none' }}>
            <CodeView ollama={ollama} />
          </div>
          {view === 'orchestrator' && (
            <WorkspaceView
              ollama={ollama}
              onOpenChat={(id) => {
                chatController.current?.openChat(id);
                setView('chat');
              }}
            />
          )}
          {view === 'connections' && <ConnectionsView onOpenAgents={() => setView('agents')} />}
          {view === 'projects' && <ProjectsView onOpenChat={openChat} />}
          {view === 'scheduler' && <SchedulerView ollama={ollama} onOpenChat={openChat} />}
          {view === 'images' && <ImagesView />}
          {view === 'transcribe' && <TranscribeView />}
          {view === 'agents' && <AgentsView ollama={ollama} onChatWithAgent={chatWithAgent} />}
          {view === 'models' && <ModelsView ollama={ollama} onChatWith={chatWith} />}
          {view === 'discover' && <DiscoverView ollama={ollama} dl={dl} />}
          {view === 'developer' && <DeveloperView ollama={ollama} onOpenUpdates={() => setView('updates')} />}
          {view === 'updates' && <UpdatesView />}
          {view === 'backup' && <BackupView />}
          {view === 'home' && <HomeView ollama={ollama} dl={dl} setView={(v) => setView(v as View)} onChatWithAgent={chatWithAgent} />}
        </div>
      </div>
    <LightboxHost />
    <Tutorial setView={(v) => setView(v as View)} />
    </div>
    </ContextMenuProvider>
  );
}
