
'use strict';

import * as vscode from 'vscode';
import { WorkspaceFolder, DebugConfiguration, ProviderResult, CancellationToken } from 'vscode';
import { MockDebugSession } from './mockDebug';
import { FileAccessor } from './mockRuntime';
import { getHtml, getImage, QASMtoQIR, submitJobGeneral } from './tools';

let currentSessionID: string;

// Function to set the session ID
export function setSessionID(sessionID: string) {
    currentSessionID = sessionID;
}

export function activateMockDebug(context: vscode.ExtensionContext, factory?: vscode.DebugAdapterDescriptorFactory) {

	context.subscriptions.push(
		// Run circuit
		vscode.commands.registerCommand('extension.mock-debug.runEditorContents', (resource: vscode.Uri) => {
			let targetResource = resource;
			if (!targetResource && vscode.window.activeTextEditor) {
				targetResource = vscode.window.activeTextEditor.document.uri;
			}
			if (targetResource) {
				vscode.debug.startDebugging(undefined, {
					type: 'mock',
					name: 'Run File',
					request: 'launch',
					program: targetResource.fsPath
				},
					{ noDebug: true }
				);
			}
		}),
		// Debug circuit
		vscode.commands.registerCommand('extension.mock-debug.debugEditorContents', (resource: vscode.Uri) => {
			let targetResource = resource;
			if (!targetResource && vscode.window.activeTextEditor) {
				targetResource = vscode.window.activeTextEditor.document.uri;
			}
			if (targetResource) {
				vscode.debug.startDebugging(undefined, {
					type: 'mock',
					name: 'Debug File',
					request: 'launch',
					program: targetResource.fsPath,
					stopOnEntry: true
				});
			}
		}),
		// C with QNative circuits: the program runs on the server under a gdb server for any gdb or lldb
		vscode.commands.registerCommand('quantagStudio.startGdbServer', (resource: vscode.Uri) => {
			let targetResource = resource;
			if (!targetResource && vscode.window.activeTextEditor) {
				targetResource = vscode.window.activeTextEditor.document.uri;
			}
			if (targetResource) {
				vscode.debug.startDebugging(undefined, {
					type: 'mock',
					name: 'gdb Server',
					request: 'launch',
					program: targetResource.fsPath,
					gdbServer: true
				});
			}
		}),
		// Debug circuit
		vscode.commands.registerCommand('extension.mock-debug.submitEditorContents', (resource: vscode.Uri) => {
			const editor = vscode.window.activeTextEditor;

			if (editor) {
				let document = editor.document;
	
				// Get the document text
				const documentText = document.getText();

				const filename =
					document.uri.scheme === "file"
						? vscode.workspace.asRelativePath(document.uri, false)
						: document.fileName;

				submitJobGeneral(documentText, filename);
			}
		}),
		
		vscode.commands.registerCommand('extension.mock-debug.buildTargetQuantinuumH1', (resource: vscode.Uri) => {
			let targetResource = resource;
			if (!targetResource && vscode.window.activeTextEditor) {
				targetResource = vscode.window.activeTextEditor.document.uri;
			}
			if (targetResource) {
				vscode.debug.startDebugging(undefined, {
					type: 'mock',
					name: 'Build for Quantinuum H1',
					request: 'launch',
					program: targetResource.fsPath,
					stopOnEntry: true
				});
			}
		}),
		vscode.commands.registerCommand('extension.mock-debug.getCircuitImage', (extensionContext: vscode.ExtensionContext, resource: vscode.Uri) => {
			let targetResource = resource;
			if (!targetResource && vscode.window.activeTextEditor) {
				targetResource = vscode.window.activeTextEditor.document.uri;
			}
			getImage(currentSessionID);
		}),
		vscode.commands.registerCommand('extension.mock-debug.getCircuitHtml', (extensionContext: vscode.ExtensionContext, resource: vscode.Uri) => {
			let targetResource = resource;
			if (!targetResource && vscode.window.activeTextEditor) {
				targetResource = vscode.window.activeTextEditor.document.uri;
			}
			getHtml(currentSessionID);
		}),	
		vscode.commands.registerCommand('extension.mock-debug.QASMtoQIR', (extensionContext: vscode.ExtensionContext, resource: vscode.Uri) => {
			const editor = vscode.window.activeTextEditor;
			if (editor) {
				let document = editor.document;
	
				// Get the document text
				const documentText = document.getText();
				QASMtoQIR(documentText);
			}
		}),
		vscode.commands.registerCommand('extension.mock-debug.toggleFormatting', (variable) => {
			const ds = vscode.debug.activeDebugSession;
			if (ds) {
				ds.customRequest('toggleFormatting');
			}
		})
	);

	registerShowCompiledQasm(context);

	context.subscriptions.push(vscode.commands.registerCommand('extension.mock-debug.getProgramName', config => {
		return vscode.window.showInputBox({
			placeHolder: "Please enter the name of a markdown file in the workspace folder",
			value: "readme.md"
		});
	}));

	// register a configuration provider for 'mock' debug type
	const provider = new MockConfigurationProvider();
	context.subscriptions.push(vscode.debug.registerDebugConfigurationProvider('mock', provider));

	// register a dynamic configuration provider for 'mock' debug type
	context.subscriptions.push(vscode.debug.registerDebugConfigurationProvider('mock', {
		provideDebugConfigurations(folder: WorkspaceFolder | undefined): ProviderResult<DebugConfiguration[]> {
			return [
				{
					name: "Dynamic Launch",
					request: "launch",
					type: "mock",
					program: "${file}"
				},
				{
					name: "Another Dynamic Launch",
					request: "launch",
					type: "mock",
					program: "${file}"
				},
				{
					name: "Mock Launch",
					request: "launch",
					type: "mock",
					program: "${file}"
				}
			];
		}
	}, vscode.DebugConfigurationProviderTriggerKind.Dynamic));

	if (!factory) {
		factory = new InlineDebugAdapterFactory();
	}
	context.subscriptions.push(vscode.debug.registerDebugAdapterDescriptorFactory('mock', factory));
	if ('dispose' in factory) {
//		context.subscriptions.push(factory);
	}

	// override VS Code's default implementation of the debug hover
	// here we match only Mock "variables", that are words starting with an '$'
	context.subscriptions.push(vscode.languages.registerEvaluatableExpressionProvider('markdown', {
		provideEvaluatableExpression(document: vscode.TextDocument, position: vscode.Position): vscode.ProviderResult<vscode.EvaluatableExpression> {

			const VARIABLE_REGEXP = /\$[a-z][a-z0-9]*/ig;
			const line = document.lineAt(position.line).text;

			let m: RegExpExecArray | null;
			while (m = VARIABLE_REGEXP.exec(line)) {
				const varRange = new vscode.Range(position.line, m.index, position.line, m.index + m[0].length);

				if (varRange.contains(position)) {
					return new vscode.EvaluatableExpression(varRange);
				}
			}
			return undefined;
		}
	}));

	// override VS Code's default implementation of the "inline values" feature"
	context.subscriptions.push(vscode.languages.registerInlineValuesProvider('markdown', {

		provideInlineValues(document: vscode.TextDocument, viewport: vscode.Range, context: vscode.InlineValueContext) : vscode.ProviderResult<vscode.InlineValue[]> {

			const allValues: vscode.InlineValue[] = [];

			for (let l = viewport.start.line; l <= context.stoppedLocation.end.line; l++) {
				const line = document.lineAt(l);
				var regExp = /\$([a-z][a-z0-9]*)/ig;	// variables are words starting with '$'
				do {
					var m = regExp.exec(line.text);
					if (m) {
						const varName = m[1];
						const varRange = new vscode.Range(l, m.index, l, m.index + varName.length);

						// value found via variable lookup
						allValues.push(new vscode.InlineValueVariableLookup(varRange, varName, false));
					}
				} while (m);
			}

			return allValues;
		}
	}));
}

class MockConfigurationProvider implements vscode.DebugConfigurationProvider {

	/**
	 * Massage a debug configuration just before a debug session is being launched,
	 * e.g. add all missing attributes to the debug configuration.
	 */
	resolveDebugConfiguration(folder: WorkspaceFolder | undefined, config: DebugConfiguration, token?: CancellationToken): ProviderResult<DebugConfiguration> {

		// if launch.json is missing or empty
		if (!config.type && !config.request && !config.name) {
			const editor = vscode.window.activeTextEditor;
			if (editor && editor.document.languageId === 'markdown') {
				config.type = 'mock';
				config.name = 'Launch';
				config.request = 'launch';
				config.program = '${file}';
				config.stopOnEntry = true;
			}
		}

		if (!config.program) {
			return vscode.window.showInformationMessage("Cannot find a program to debug").then(_ => {
				return undefined;	// abort launch
			});
		}

		return config;
	}
}

export const workspaceFileAccessor: FileAccessor = {
	isWindows: typeof process !== 'undefined' && process.platform === 'win32',
	async readFile(path: string): Promise<Uint8Array> {
		let uri: vscode.Uri;
		try {
			uri = pathToUri(path);
		} catch (e) {
			return new TextEncoder().encode(`cannot read '${path}'`);
		}

		return await vscode.workspace.fs.readFile(uri);
	},
	async writeFile(path: string, contents: Uint8Array) {
		await vscode.workspace.fs.writeFile(pathToUri(path), contents);
	}
};

function pathToUri(path: string) {
	try {
		return vscode.Uri.file(path);
	} catch (e) {
		return vscode.Uri.parse(path);
	}
}

class InlineDebugAdapterFactory implements vscode.DebugAdapterDescriptorFactory {

	createDebugAdapterDescriptor(_session: vscode.DebugSession): ProviderResult<vscode.DebugAdapterDescriptor> {
		return new vscode.DebugAdapterInlineImplementation(new MockDebugSession(workspaceFileAccessor));
	}
}

/*
 * "Show Compiled OpenQASM": opens the VS Code Disassembly view of the paused debug session.
 * QSCore lists the OpenQASM that runs (compiled from Python or C++) as the instructions,
 * with the source line of every instruction, so the view highlights the current QASM
 * instruction and stepping moves through the source file and the QASM together.
 * Without a debug session the command starts debugging the active file (it stops on entry)
 * and opens the view at the first stop.
 */
function registerShowCompiledQasm(context: vscode.ExtensionContext) {
	const openDisassembly = () => vscode.commands.executeCommand('debug.action.openDisassemblyView');
	let openOnNextStop = false;

	context.subscriptions.push(vscode.debug.registerDebugAdapterTrackerFactory('mock', {
		createDebugAdapterTracker(_session: vscode.DebugSession) {
			return {
				onDidSendMessage: (message: any) => {
					if (openOnNextStop && message && message.type === 'event' && message.event === 'stopped') {
						openOnNextStop = false;
						// let VS Code load the stack frame (instruction pointer) first
						setTimeout(openDisassembly, 300);
					}
				},
				onExit: () => { openOnNextStop = false; }
			};
		}
	}));

	context.subscriptions.push(vscode.commands.registerCommand('quantagStudio.showCompiledQasm', async (resource?: vscode.Uri) => {
		const session = vscode.debug.activeDebugSession;
		if (session && session.type === 'mock') {
			await openDisassembly();
			return;
		}
		const target = resource || vscode.window.activeTextEditor?.document.uri;
		if (!target) {
			vscode.window.showInformationMessage('Open a Python, C++ or OpenQASM file to show its compiled OpenQASM.');
			return;
		}
		openOnNextStop = true;
		const started = await vscode.debug.startDebugging(undefined, {
			type: 'mock',
			name: 'Debug File',
			request: 'launch',
			program: target.fsPath,
			stopOnEntry: true
		});
		if (!started) {
			openOnNextStop = false;
		}
	}));
}
