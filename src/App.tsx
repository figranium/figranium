import { Suspense, useState, useEffect, useRef, useCallback } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { Task, ViewMode, Results } from './types';

import Sidebar from './components/Sidebar';
import AuthScreen from './components/AuthScreen';
import DashboardScreen from './components/DashboardScreen';
import LoadingScreen, { type LoadingScreenVariant } from './components/LoadingScreen';
import CenterAlert from './components/app/CenterAlert';
import CenterConfirm from './components/app/CenterConfirm';
import ReleaseNotesModal from './components/app/ReleaseNotesModal';
import SubscriptionModal from './components/SubscriptionModal';
import type { MarketplaceTemplate } from './components/TemplateGallery';

import { isCloud } from './platform/runtime';
import { authorizedCloudFetch } from './platform/api';
import { useAuth } from './hooks/useAuth';
import { useTasks } from './hooks/useTasks';
import { useExecution } from './hooks/useExecution';
import { useUI } from './hooks/useUI';
import { useTheme } from './hooks/useTheme';
import { serializeTaskSnapshot } from './utils/taskUtils';
import { lazyWithRetry } from './utils/lazyWithRetry';

const CookiesScreen = lazyWithRetry(() => import('./components/CookiesScreen'));
const EditorScreen = lazyWithRetry(() => import('./components/EditorScreen'));
const SettingsScreen = lazyWithRetry(() => import('./components/SettingsScreen'));
const ExecutionsScreen = lazyWithRetry(() => import('./components/ExecutionsScreen'));
const ExecutionDetailScreen = lazyWithRetry(() => import('./components/ExecutionDetailScreen'));
const CabinetsScreen = lazyWithRetry(() => import('./components/CabinetsScreen'));
const TemplatesScreen = lazyWithRetry(() => import('./components/TemplatesScreen'));
const NotFoundScreen = lazyWithRetry(() => import('./components/NotFoundScreen'));
const EditorLoader = lazyWithRetry(() => import('./components/app/EditorLoader'));

const getLoadingVariant = (pathname: string): LoadingScreenVariant => {
    if (pathname.startsWith('/tasks/')) return 'editor';
    if (pathname.startsWith('/templates')) return 'templates';
    if (pathname.startsWith('/vault') || pathname.startsWith('/cookies') || pathname.startsWith('/passwords')) return 'vault';
    if (pathname.startsWith('/settings')) return 'settings';
    if (pathname.startsWith('/executions/')) return 'execution-detail';
    if (pathname.startsWith('/executions')) return 'executions';
    if (pathname.startsWith('/cabinets')) return 'cabinets';
    if (pathname === '/' || pathname.startsWith('/dashboard')) return 'dashboard';
    return 'not-found';
};

export default function App() {
    const navigate = useNavigate();
    const location = useLocation();

    // UI Hooks
    const { centerAlert, setCenterAlert, centerConfirm, showAlert, requestConfirm, closeConfirm } = useUI();

    // Theme Hook
    useTheme();

    // Auth Hook
    const { authStatus, authError, authBusy, handleAuthSubmit, handleTwoFactorSubmit, cancelTwoFactor, logout } = useAuth();

    // Task Hook
    const {
        tasks,
        tasksLoaded,
        tasksError,
        currentTask,
        setCurrentTask,
        loadTasks,
        touchTask,
        createNewTask,
        editTask,
        deleteTask,
        saveTask,
        exportTasks,
        importTasks,
        importTemplate
    } = useTasks(navigate, showAlert, requestConfirm);

    // Execution Hook
    const {
        isExecuting,
        isStopping,
        isHeadfulOpen,
        isHeadfulStarting,
        results,
        setResults,
        activeRunId,
        activeTaskId,
        useNovnc,
        runTaskWithSnapshot,
        stopTask,
        openHeadful,
        stopHeadful
    } = useExecution(showAlert);

    // Reload tasks when auth is confirmed (fixes race condition on restart)
    useEffect(() => {
        if (authStatus === 'authenticated') {
            loadTasks();
        }
    }, [authStatus]);

    const [isSubscriptionModalOpen, setIsSubscriptionModalOpen] = useState(false);
    const [subscriptionModalReason, setSubscriptionModalReason] = useState<string | null>(null);

    // Event listener for subscription required prompts across the app
    useEffect(() => {
        const handler = (e: Event) => {
            const detail = (e as CustomEvent).detail;
            setSubscriptionModalReason(detail?.message || 'An active Cloud subscription is required to perform this action.');
            setIsSubscriptionModalOpen(true);
        };
        window.addEventListener('figranium:subscription-required', handler);
        return () => window.removeEventListener('figranium:subscription-required', handler);
    }, []);

    // On authenticated load in Cloud mode, check billing status and prompt on signup/first entry if unsubscribed
    useEffect(() => {
        if (authStatus !== 'authenticated' || !isCloud) return;
        const popupShownKey = 'figranium.subscriptionPopupShown';
        if (sessionStorage.getItem(popupShownKey)) return;

        let cancelled = false;
        const checkBilling = async () => {
            try {
                const response = await authorizedCloudFetch('/api/v1/billing');
                if (!response.ok) return;
                const data = await response.json();
                if (cancelled) return;
                if (data && data.status !== 'active') {
                    sessionStorage.setItem(popupShownKey, 'true');
                    setSubscriptionModalReason('Welcome to Figranium Cloud! Subscribe to Cloud Mini to run automated tasks and launch isolated cloud browsers.');
                    setIsSubscriptionModalOpen(true);
                }
            } catch {
                // Non-blocking
            }
        };
        void checkBilling();
        return () => { cancelled = true; };
    }, [authStatus]);

    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
    const lastSavedSnapshot = useRef('');
    const [editorView, setEditorView] = useState<ViewMode>('visual');
    const [triggerExpanded, setTriggerExpanded] = useState(false);
    const [pinnedResultsByTask, setPinnedResultsByTask] = useState<Record<string, Results>>({});

    const pinnedResultsKey = 'figranium.pinnedResults';
    const getTaskKey = (task?: Task | null) => task?.id ? String(task.id) : 'new';
    const currentTaskKey = getTaskKey(currentTask);
    const isCurrentTaskExecuting = isExecuting && activeTaskId === currentTaskKey;
    const isCurrentTaskStopping = isStopping && activeTaskId === currentTaskKey;
    const currentTaskRunId = isCurrentTaskExecuting ? activeRunId : null;
    const pinnedResults = currentTask ? pinnedResultsByTask[currentTaskKey] || null : null;

    useEffect(() => {
        let title = 'Figranium Browsers';

        if (authStatus === 'login') title = 'Sign In | Figranium Browsers';
        else if (authStatus === 'setup') title = 'Setup | Figranium Browsers';
        else if (authStatus === 'two_factor') title = 'Verify | Figranium Browsers';
        else if (authStatus === 'checking') title = 'Loading | Figranium Browsers';
        else if (location.pathname === '/' || location.pathname === '/dashboard') title = 'Dashboard | Figranium Browsers';
        else if (location.pathname.startsWith('/tasks')) {
            const taskName = currentTask?.name?.trim();
            title = `${taskName || (location.pathname === '/tasks/new' ? 'New Task' : 'Task Editor')} | Figranium Browsers`;
        } else if (location.pathname.startsWith('/settings')) title = 'Settings | Figranium Browsers';
        else if (location.pathname === '/templates') title = 'Templates | Figranium Browsers';
        else if (location.pathname === '/vault') title = 'Vault | Figranium Browsers';
        else if (location.pathname === '/executions') title = 'Executions | Figranium Browsers';
        else if (location.pathname.startsWith('/executions/')) title = 'Execution Detail | Figranium Browsers';
        else if (location.pathname.startsWith('/cabinets')) title = 'Cabinets | Figranium Browsers';
        else title = 'Not Found | Figranium Browsers';

        document.title = title;
    }, [authStatus, location.pathname, currentTask?.name]);

    useEffect(() => {
        try {
            const stored = localStorage.getItem(pinnedResultsKey);
            if (stored) {
                const parsed = JSON.parse(stored);
                if (parsed && typeof parsed === 'object') {
                    setPinnedResultsByTask(parsed);
                }
            }
        } catch {
            // ignore
        }
    }, []);

    useEffect(() => {
        try {
            localStorage.setItem(pinnedResultsKey, JSON.stringify(pinnedResultsByTask));
        } catch {
            // ignore
        }
    }, [pinnedResultsByTask]);

    useEffect(() => {
        if (!location.pathname.startsWith('/tasks') && editorView === 'history') {
            setEditorView('visual');
        }
    }, [location.pathname, editorView]);

    useEffect(() => {
        if (location.pathname === '/tasks/new' && !currentTask) {
            setTriggerExpanded(true);
            createNewTask(setResults, setHasUnsavedChanges);
        }
    }, [location.pathname]);

    useEffect(() => {
        if (!currentTask) {
            setHasUnsavedChanges(false);
            return;
        }
        const snapshot = serializeTaskSnapshot(currentTask);
        setHasUnsavedChanges(snapshot !== lastSavedSnapshot.current);
    }, [currentTask]);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const handler = (event: BeforeUnloadEvent) => {
            if (!hasUnsavedChanges) return;
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', handler);
        return () => window.removeEventListener('beforeunload', handler);
    }, [hasUnsavedChanges]);

    const markTaskAsSaved = useCallback((task: Task | null) => {
        lastSavedSnapshot.current = serializeTaskSnapshot(task);
        setHasUnsavedChanges(false);
    }, []);

    const pinResults = (data: Results) => {
        if (!currentTask) return;
        setPinnedResultsByTask((prev) => ({ ...prev, [currentTaskKey]: data }));
    };

    const unpinResults = () => {
        if (!currentTask) return;
        setPinnedResultsByTask((prev) => {
            const next = { ...prev };
            delete next[currentTaskKey];
            return next;
        });
    };

    const getCurrentScreen = () => {
        if (location.pathname.startsWith('/tasks')) return 'editor';
        if (location.pathname.startsWith('/settings')) return 'settings';
        if (location.pathname === '/templates') return 'templates';
        if (location.pathname === '/vault') return 'vault';
        if (location.pathname.startsWith('/executions')) return 'executions';
        if (location.pathname === '/cabinets') return 'cabinets';
        return 'dashboard';
    };

    const handleNavigate = useCallback((s: 'dashboard' | 'editor' | 'vault' | 'templates' | 'settings' | 'executions' | 'cabinets') => {
        if (s === 'dashboard') navigate('/dashboard');
        else if (s === 'templates') navigate('/templates');
        else if (s === 'vault') navigate('/vault');
        else if (s === 'settings') {
            navigate('/settings');
        } else if (s === 'executions') {
            navigate('/executions');
        } else if (s === 'cabinets') {
            navigate('/cabinets');
        }
    }, [navigate]);

    const handleNewTask = useCallback(() => {
        setTriggerExpanded(true);
        createNewTask(setResults, setHasUnsavedChanges);
    }, [createNewTask, setResults, setHasUnsavedChanges]);

    const handleImportTemplate = useCallback(async (template: MarketplaceTemplate) => {
        try {
            const saved = await importTemplate(template.configuration);
            // Track only completed imports. Tracking is best-effort: it must not
            // turn a successfully saved local task into an import failure.
            void fetch(`/api/templates/${encodeURIComponent(template.id)}/import`, {
                method: 'POST', credentials: 'include'
            }).catch(() => {});
            setCurrentTask(saved);
            setResults(null);
            setTriggerExpanded(false);
            markTaskAsSaved(saved);
            showAlert(`Imported ${saved.name}.`, 'success');
            navigate(`/tasks/${saved.id}`);
        } catch (error: any) {
            showAlert(`Failed to import template: ${error?.message || 'Unknown error'}`, 'error');
            throw error;
        }
    }, [importTemplate, markTaskAsSaved, navigate, setCurrentTask, setResults, showAlert]);

    const handleEditTask = useCallback((task: Task) => {
        setTriggerExpanded(false);
        editTask(task, markTaskAsSaved, setResults);
    }, [editTask, markTaskAsSaved, setResults]);

    const handleDeleteTask = useCallback((id: string) => {
        deleteTask(id, location.pathname);
    }, [deleteTask, location.pathname]);

    const handleSaveTask = useCallback((t: Task | undefined, createVersion?: boolean) => {
        return saveTask(markTaskAsSaved, location.pathname, t, createVersion);
    }, [saveTask, markTaskAsSaved, location.pathname]);

    const handleLogout = useCallback(() => {
        logout(requestConfirm);
    }, [logout, requestConfirm]);

    useEffect(() => {
        const handleGlobalKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement;
            if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
                return;
            }

            if (e.altKey) {
                // Option-number on macOS can produce a symbol for `key`; `code`
                // stays tied to the physical number row on every platform.
                switch (e.code) {
                    case 'Digit1':
                        e.preventDefault();
                        handleNavigate('dashboard');
                        break;
                    case 'Digit2':
                        e.preventDefault();
                        handleNavigate('templates');
                        break;
                    case 'Digit3':
                        e.preventDefault();
                        handleNavigate('executions');
                        break;
                    case 'Digit4':
                        e.preventDefault();
                        handleNavigate('cabinets');
                        break;
                    case 'Digit5':
                        e.preventDefault();
                        handleNavigate('settings');
                        break;
                    case 'KeyN':
                        e.preventDefault();
                        handleNewTask();
                        break;
                    case 'KeyL':
                        e.preventDefault();
                        handleLogout();
                        break;
                }
            }
        };

        window.addEventListener('keydown', handleGlobalKeyDown);
        return () => window.removeEventListener('keydown', handleGlobalKeyDown);
    }, [handleNavigate, handleNewTask, handleLogout]);

    let content: React.ReactNode;
    if (authStatus === 'login' || authStatus === 'setup' || authStatus === 'two_factor') {
        if (isCloud) {
            const OfficialAuthUI = window.__FIGRANIUM_CLOUD_AUTH_UI__;
            content = OfficialAuthUI ? <OfficialAuthUI /> : <LoadingScreen variant="auth" title="Authentication unavailable" subtitle="Neon Auth UI is not configured" />;
        } else {
            content = (
                <AuthScreen
                    status={authStatus}
                    onSubmit={handleAuthSubmit}
                    onTwoFactorSubmit={handleTwoFactorSubmit}
                    onCancelTwoFactor={cancelTwoFactor}
                    error={authError}
                    busy={authBusy}
                />
            );
        }
    } else if (authStatus === 'checking') {
        content = <LoadingScreen variant="auth" title="Authenticating" subtitle="Verifying session state" />;
    } else {
        content = (
            <div className="h-full flex flex-row overflow-hidden" style={{ backgroundColor: 'var(--app-bg)' }}>
                <ReleaseNotesModal />
                <Sidebar
                    onNavigate={handleNavigate}
                    onNewTask={handleNewTask}
                    onLogout={handleLogout}
                    currentScreen={getCurrentScreen()}
                />

                <Suspense fallback={<LoadingScreen variant={getLoadingVariant(location.pathname)} title="Loading page" subtitle="Preparing your workspace" />}>
                    <Routes>
                    <Route path="/login" element={<Navigate to="/dashboard" replace />} />
                    <Route path="/signup" element={<Navigate to="/dashboard" replace />} />
                    <Route path="/" element={<DashboardScreen tasks={tasks} tasksLoaded={tasksLoaded} tasksError={tasksError} onRetryTasks={() => { void loadTasks(true); }} onNewTask={handleNewTask} onEditTask={handleEditTask} onDeleteTask={handleDeleteTask} onExportTasks={exportTasks} onImportTasks={importTasks} onCreateFromTemplate={() => navigate('/templates')} onImportTemplate={handleImportTemplate} />} />
                    <Route path="/dashboard" element={<DashboardScreen tasks={tasks} tasksLoaded={tasksLoaded} tasksError={tasksError} onRetryTasks={() => { void loadTasks(true); }} onNewTask={handleNewTask} onEditTask={handleEditTask} onDeleteTask={handleDeleteTask} onExportTasks={exportTasks} onImportTasks={importTasks} onCreateFromTemplate={() => navigate('/templates')} onImportTemplate={handleImportTemplate} />} />
                    <Route path="/templates" element={<TemplatesScreen onImport={handleImportTemplate} />} />
                    <Route path="/vault" element={<CookiesScreen onNotify={showAlert} onConfirm={requestConfirm} />} />
                    <Route path="/cookies" element={<Navigate to="/vault" replace />} />
                    <Route path="/passwords" element={<Navigate to="/vault" replace />} />
                    <Route path="/tasks/new" element={
                        currentTask ? (
                            <EditorScreen
                                currentTask={currentTask}
                                setCurrentTask={setCurrentTask}
                                tasks={tasks}
                                editorView={editorView}
                                setEditorView={setEditorView}
                                triggerExpanded={triggerExpanded}
                                setTriggerExpanded={setTriggerExpanded}
                                isExecuting={isCurrentTaskExecuting}
                                isStopping={isCurrentTaskStopping}
                                onSave={handleSaveTask}
                                onRun={() => runTaskWithSnapshot(currentTask, currentTask, setCurrentTask)}
                                results={results}
                                pinnedResults={pinnedResults}
                                onConfirm={requestConfirm}
                                onNotify={showAlert}
                                onPinResults={pinResults}
                                onUnpinResults={unpinResults}
                                runId={currentTaskRunId}
                                onStop={() => stopTask()}
                                isHeadfulOpen={isHeadfulOpen}
                                isHeadfulStarting={isHeadfulStarting}
                                onOpenHeadful={(url, targetActionId, taskSnapshot, variables) => openHeadful(url, targetActionId, taskSnapshot, variables)}
                                onStopHeadful={stopHeadful}
                                useNovnc={useNovnc}
                            />
                        ) : <LoadingScreen variant="editor" title="Loading workspace" subtitle="Preparing task workspace" />
                    } />
                    <Route
                        path="/tasks/:id"
                        element={
                            <EditorLoader
                                tasks={tasks}
                                loadTasks={loadTasks}
                                touchTask={touchTask}
                                currentTask={currentTask}
                                setCurrentTask={setCurrentTask}
                                editorView={editorView}
                                setEditorView={setEditorView}
                                triggerExpanded={triggerExpanded}
                                setTriggerExpanded={setTriggerExpanded}
                                isExecuting={isCurrentTaskExecuting}
                                isStopping={isCurrentTaskStopping}
                                onSave={handleSaveTask}
                                onRun={() => runTaskWithSnapshot(currentTask, currentTask, setCurrentTask)}
                                results={results}
                                pinnedResults={pinnedResults}
                                onConfirm={requestConfirm}
                                onNotify={showAlert}
                                onPinResults={pinResults}
                                onUnpinResults={unpinResults}
                                runId={currentTaskRunId}
                                onStop={() => stopTask()}
                                onTaskLoaded={markTaskAsSaved}
                                isHeadfulOpen={isHeadfulOpen}
                                isHeadfulStarting={isHeadfulStarting}
                                onOpenHeadful={(url, targetActionId, taskSnapshot, variables) => openHeadful(url, targetActionId, taskSnapshot, variables)}
                                onStopHeadful={stopHeadful}
                                useNovnc={useNovnc}
                            />
                        }
                    />
                    <Route path="/settings" element={
                        <SettingsScreen
                            onConfirm={requestConfirm}
                            onNotify={showAlert}
                            onLogout={handleLogout}
                        />
                    } />
                    <Route path="/settings/:section" element={
                        <SettingsScreen
                            onConfirm={requestConfirm}
                            onNotify={showAlert}
                            onLogout={handleLogout}
                        />
                    } />
                    <Route path="/executions" element={<ExecutionsScreen onConfirm={requestConfirm} onNotify={showAlert} />} />
                    <Route path="/executions/:id" element={<ExecutionDetailScreen onConfirm={requestConfirm} onNotify={showAlert} />} />
                    <Route path="/cabinets" element={<CabinetsScreen onConfirm={requestConfirm} onNotify={showAlert} />} />
                    <Route path="/cabinets/:cabinetId" element={<CabinetsScreen onConfirm={requestConfirm} onNotify={showAlert} />} />
                    <Route path="*" element={<NotFoundScreen onBack={() => navigate('/dashboard')} />} />
                    </Routes>
                </Suspense>
            </div>
        );
    }

    return (
        <div className="h-full">
            <SubscriptionModal
                isOpen={isSubscriptionModalOpen}
                onClose={() => setIsSubscriptionModalOpen(false)}
                reason={subscriptionModalReason}
            />
            {centerAlert && (
                <CenterAlert
                    message={centerAlert.message}
                    tone={centerAlert.tone}
                    onClose={() => setCenterAlert(null)}
                />
            )}
            {centerConfirm && (
                <CenterConfirm
                    request={centerConfirm}
                    onResolve={closeConfirm}
                />
            )}
            {content}
        </div>
    );
}
