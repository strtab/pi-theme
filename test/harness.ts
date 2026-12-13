/**
 * Test harness: fakes pi's ExtensionAPI / ExtensionUIContext /
 * ToolRenderContext in Node so the extension can be loaded, fed events, and
 * have its render output asserted without a real TUI.
 *
 * Based on: pi-coding-agent/dist/core/extensions/types.d.ts
 * (ExtensionAPI:867, ExtensionUIContext:68, ToolRenderContext:315,
 *   event shapes AgentStartEvent:537 / TurnStartEvent:550 / ToolExecutionStartEvent:579, etc.)
 *
 * Design principle: the fake implements only the members the extension actually
 * uses (tallied via grep `pi\.` / `ctx\.ui\.`); everything else is deliberately
 * omitted, so if the extension starts using a new member, tests fail loudly
 * instead of silently getting undefined.
 */
import { EventEmitter } from "node:events";

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

/** Test double for a pi-tui Theme: fg(token, text) / bold(text) are the only members the extension uses. */
export class FakeTheme {
	name = "fake";
	/** Records the token of every fg call so assertions can check "which theme token was used". */
	fgCalls: Array<{ token: string; text: string }> = [];
	constructor(name = "fake") {
		this.name = name;
	}
	fg(token: string, text: string): string {
		this.fgCalls.push({ token, text });
		return text;
	}
	bold(text: string): string {
		return text;
	}
	getColorMode(): "dark" | "light" {
		return "dark";
	}
}

// ---------------------------------------------------------------------------
// UI context
// ---------------------------------------------------------------------------

/** Test double for ExtensionUIContext (types.d.ts:68). All set* calls only record, no rendering. */
export class FakeUI {
	theme: FakeTheme;
	workingMessage: string | undefined;
	workingVisible = true;
	workingIndicator: unknown = undefined;
	hiddenThinkingLabel: string | undefined;
	footerFactory: unknown = undefined;
	headerFactory: unknown = undefined;
	title: string | undefined;
	widgets = new Map<string, unknown>();
	statuses = new Map<string, string | undefined>();
	notifications: Array<{ message: string; type?: string }> = [];
	toolsExpanded = false;
	editorText = "";
	/** footerData double passed to the setFooter factory (status-line uses onBranchChange). */
	footerData = makeFakeFooterData();

	constructor(theme?: FakeTheme) {
		this.theme = theme ?? new FakeTheme();
	}
	notify(message: string, type?: string): void {
		this.notifications.push({ message, type });
	}
	setStatus(key: string, text: string | undefined): void {
		this.statuses.set(key, text);
	}
	setWorkingMessage(message?: string): void {
		this.workingMessage = message;
	}
	setWorkingVisible(visible: boolean): void {
		this.workingVisible = visible;
	}
	setWorkingIndicator(options?: unknown): void {
		this.workingIndicator = options;
	}
	setHiddenThinkingLabel(label?: string): void {
		this.hiddenThinkingLabel = label;
	}
	setFooter(factory?: unknown): void {
		this.footerFactory = factory;
	}
	setHeader(factory?: unknown): void {
		this.headerFactory = factory;
	}
	setTitle(title: string): void {
		this.title = title;
	}
	setWidget(key: string, content?: unknown): void {
		if (content === undefined) this.widgets.delete(key);
		else this.widgets.set(key, content);
	}
	getToolsExpanded(): boolean {
		return this.toolsExpanded;
	}
	setToolsExpanded(v: boolean): void {
		this.toolsExpanded = v;
	}
	pasteToEditor(_text: string): void {}
	setEditorText(text: string): void {
		this.editorText = text;
	}
	getEditorText(): string {
		return this.editorText;
	}
	async select(): Promise<string | undefined> {
		return undefined;
	}
	async confirm(): Promise<boolean> {
		return false;
	}
	async input(): Promise<string | undefined> {
		return undefined;
	}
	onTerminalInput(): () => void {
		return () => {};
	}
	getAllThemes(): Array<{ name: string; path?: string }> {
		return [];
	}
	getTheme(): undefined {
		return undefined;
	}
	setTheme(): { success: boolean } {
		return { success: true };
	}
	async custom(): Promise<unknown> {
		return undefined;
	}
	async editor(): Promise<string | undefined> {
		return undefined;
	}
	addAutocompleteProvider(): void {}
	setEditorComponent(): void {}
	getEditorComponent(): undefined {
		return undefined;
	}
}

export function makeFakeFooterData() {
	const branchListeners = new Set<() => void>();
	return {
		branch: "main",
		onBranchChange(cb: () => void): () => void {
			branchListeners.add(cb);
			return () => branchListeners.delete(cb);
		},
		fireBranchChange(): void {
			for (const cb of branchListeners) cb();
		},
	};
}

// ---------------------------------------------------------------------------
// ToolRenderContext
// ---------------------------------------------------------------------------

export interface FakeToolCtxOverrides {
	args?: Record<string, unknown>;
	toolCallId?: string;
	invalidate?: () => void;
	lastComponent?: unknown;
	state?: Record<string, unknown>;
	cwd?: string;
	executionStarted?: boolean;
	argsComplete?: boolean;
	isPartial?: boolean;
	expanded?: boolean;
	showImages?: boolean;
	isError?: boolean;
}

/** Test double for ToolRenderContext (types.d.ts:315). invalidate defaults to a spy. */
export function makeToolCtx(overrides: FakeToolCtxOverrides = {}): {
	ctx: any;
	invalidateCalls: { count: number };
} {
	const invalidateCalls = { count: 0 };
	const ctx = {
		args: {},
		toolCallId: "call-1",
		invalidate: () => {
			invalidateCalls.count++;
		},
		lastComponent: undefined,
		state: {},
		cwd: process.cwd(),
		executionStarted: true,
		argsComplete: true,
		isPartial: false,
		expanded: false,
		showImages: false,
		isError: false,
		...overrides,
	};
	return { ctx, invalidateCalls };
}

// ---------------------------------------------------------------------------
// ExtensionAPI
// ---------------------------------------------------------------------------

type Handler = (event: any, ctx: any) => unknown | Promise<unknown>;

/** Test double for ExtensionAPI (types.d.ts:867). */
export class FakePi {
	private handlers = new Map<string, Set<Handler>>();
	/** Captured registerTool calls: name -> ToolDefinition */
	tools = new Map<string, any>();
	commands = new Map<string, any>();
	shortcuts = new Map<string, any>();
	flags = new Map<string, { type: string; default?: unknown; value?: unknown }>();
	messageRenderers = new Map<string, any>();
	markdownTransformers: any[] = [];
	entryRenderers = new Map<string, any>();
	appendedEntries: Array<{ customType: string; data: unknown }> = [];
	sentMessages: any[] = [];
	sessionName: string | undefined;
	labels = new Map<string, string | undefined>();
	activeTools: string[] = [];
	/** Return value of getAllTools() */
	allToolsList: any[] = [];
	commandsList: any[] = [];
	thinkingLevel: string = "medium";
	model: any = { id: "fake-model", name: "Fake Model" };
	providers = new Map<string, any>();
	ui = new FakeUI();
	events = new EventEmitter();
	cwd = process.cwd();
	mode: "tui" | "rpc" | "json" | "print" = "tui";
	hasUI = true;
	/** sessionManager double for ctx (used when the extension reads history messages) */
	sessionManager = makeFakeSessionManager();
	modelRegistry = {};
	scopedModels: any[] = [];

	on(event: string, handler: Handler): void {
		if (!this.handlers.has(event)) this.handlers.set(event, new Set());
		this.handlers.get(event)!.add(handler);
	}

	/** Emit an event, awaiting all handlers. Returns the array of handler results. */
	async emit(event: string, payload: Record<string, unknown> = {}): Promise<any[]> {
		const ev = { type: event, ...payload };
		const ctx = this.ctx();
		const hs = this.handlers.get(event);
		if (!hs) return [];
		const results: any[] = [];
		for (const h of [...hs]) results.push(await h(ev, ctx));
		return results;
	}

	/** ExtensionContext handed to extension event handlers (types.d.ts:209). */
	ctx(): any {
		return {
			ui: this.ui,
			mode: this.mode,
			hasUI: this.hasUI,
			cwd: this.cwd,
			sessionManager: this.sessionManager,
			modelRegistry: this.modelRegistry,
			model: this.model,
			scopedModels: this.scopedModels,
			thinkingLevel: this.thinkingLevel,
			isIdle: () => true,
			isProjectTrusted: () => true,
			signal: undefined,
			abort(): void {},
			hasPendingMessages: () => false,
			shutdown(): void {},
			getContextUsage: () => undefined,
			compact(): void {},
			getSystemPrompt: () => "",
		};
	}

	registerTool(tool: any): void {
		this.tools.set(tool.name, tool);
	}
	registerCommand(name: string, opts: any): void {
		this.commands.set(name, opts);
	}
	registerShortcut(id: string, opts: any): void {
		this.shortcuts.set(id, opts);
	}
	registerFlag(name: string, opts: any): void {
		this.flags.set(name, opts);
	}
	getFlag(name: string): unknown {
		return this.flags.get(name)?.value;
	}
	registerMessageRenderer(customType: string, renderer: any): void {
		this.messageRenderers.set(customType, renderer);
	}
	registerMarkdownTransformer(transformer: any): void {
		this.markdownTransformers.push(transformer);
	}
	registerEntryRenderer(customType: string, renderer: any): void {
		this.entryRenderers.set(customType, renderer);
	}
	sendMessage(message: any, options?: unknown): void {
		this.sentMessages.push({ ...message, options });
	}
	sendUserMessage(): void {}
	appendEntry(customType: string, data?: unknown): void {
		this.appendedEntries.push({ customType, data });
	}
	setSessionName(name: string): void {
		this.sessionName = name;
	}
	getSessionName(): string | undefined {
		return this.sessionName;
	}
	setLabel(entryId: string, label: string | undefined): void {
		this.labels.set(entryId, label);
	}
	async exec(): Promise<{ stdout: string; stderr: string; exitCode: number }> {
		return { stdout: "", stderr: "", exitCode: 0 };
	}
	getActiveTools(): string[] {
		return this.activeTools;
	}
	getAllTools(): any[] {
		return this.allToolsList;
	}
	setActiveTools(toolNames: string[]): void {
		this.activeTools = toolNames;
	}
	getCommands(): any[] {
		return this.commandsList;
	}
	async setModel(): Promise<boolean> {
		return true;
	}
	getThinkingLevel(): string {
		return this.thinkingLevel;
	}
	setThinkingLevel(level: string): void {
		this.thinkingLevel = level;
	}
	registerProvider(name: string, config?: any): void {
		this.providers.set(name, config);
	}
	unregisterProvider(name: string): void {
		this.providers.delete(name);
	}
}

export function makeFakeSessionManager() {
	const entries: any[] = [];
	return {
		entries,
		getEntries: () => entries,
		getBranch: (_fromId?: string) => entries,
		getSessionId: () => "test-session-id",
		getSessionName: () => undefined,
		getCurrentSession: () => ({ entries }),
	};
}

// ---------------------------------------------------------------------------
// Loading the extension
// ---------------------------------------------------------------------------

/**
 * Loads extension/index.ts and registers it on a FakePi.
 *
 * Note: the ESM module graph is cached, so repeated loadExtension calls in the
 * same process share the extension modules' module-level state (private state
 * of spinner/grouping etc. persists). Tests needing clean state should live in
 * their own test file (node:test runs one process per file).
 */
export async function loadExtension(pi?: FakePi): Promise<FakePi> {
	const fake = pi ?? new FakePi();
	const mod = await import("../extension/index.js");
	(mod as any).default(fake);
	return fake;
}

/** Emit session_start (footer/header/grouping etc. all initialize on this event). */
export async function startSession(pi: FakePi, reason: "startup" | "reload" | "new" | "resume" | "fork" = "startup"): Promise<void> {
	await pi.emit("session_start", { reason });
}
