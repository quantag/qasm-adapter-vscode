
'use strict';

import * as Net from 'net';
import * as vscode from 'vscode';
import { randomBytes } from 'crypto';
import { tmpdir } from 'os';
import { join } from 'path';
import { platform } from 'process';
import { ProviderResult } from 'vscode';
import { MockDebugSession } from './mockDebug';
import { activateMockDebug, setSessionID, workspaceFileAccessor } from './activateMockDebug';
import {log, parseJwt, readConfig} from './tools';
import { programLocation, uploadProjectFiles } from './upload';
import { getUserID, RemoteFileSystemProvider, setUserID } from './remoteFileSystemProvider';
import { openNodesPanel } from './nodesPanel';

import * as path from 'path';

import { 
  DetectFnInfo,
  getConfig,
  detectFromBackend,
  compileGuppyFunctions,
  saveArtifacts
} from './guppyTools';

import { GuppyCodeLensProvider } from "./GuppyCodeLensProvider";
import { QasmHoverProvider } from './QasmHoverProvider';
import { CudaQCodeLensProvider } from './cudaqCodeLensProvider';
import { BACKEND_URL, Config, DEBUG_SERVER_HOST, DEBUG_SERVER_PORT, LEGACY_DEBUG_HOSTS, updateConfig } from "./config";
import { openJobsPanel } from './jobsPanel';

/*
 * The compile time flag 'runMode' controls how the debug adapter is run.
 * Please note: the test suite only supports 'external' mode.
 */
const runMode: 'external' | 'server' | 'namedPipeServer' | 'inline' = 'server';


const config = vscode.workspace.getConfiguration('remoteFiles');
const apiBaseUrl = config.get<string>('baseUrl', `${BACKEND_URL}/files`);
let statusBarItem: vscode.StatusBarItem;
const AUTH_CHECK_URL = Config["auth.check"];
const AUTH_START_URL = Config["auth.start"];
const AUTH_POLL_INTERVAL = 2000;


export function activate(context: vscode.ExtensionContext) {

	// Detect if we are in Web mode
	const isWeb = vscode.env.uiKind === vscode.UIKind.Web;

	// Set a custom context key (true if running in Desktop)
	vscode.commands.executeCommand('setContext', 'quantag.isDesktop', !isWeb);

	// Desktop: the program's project root and its path from there go into the launch
	// configuration; the files are uploaded relative to the root and QSCore finds the
	// program by programRelative
	context.subscriptions.push(vscode.debug.registerDebugConfigurationProvider('mock', {
		resolveDebugConfigurationWithSubstitutedVariables(_folder, config) {
			if (!isWeb && typeof config.program === 'string' && !config.programRelative) {
				const location = programLocation(config.program);
				if (location) {
					config.projectRoot = location.projectRoot;
					config.programRelative = location.programRelative;
				}
			}
			return config;
		}
	}));

	// debug adapters can be run in different ways by using a vscode.DebugAdapterDescriptorFactory:
	switch (runMode) {
		case 'server':
			// run the debug adapter as a server inside the extension and communicate via a socket
			activateMockDebug(context, new MockDebugAdapterServerDescriptorFactory());
			break;

		case 'namedPipeServer':
			// run the debug adapter as a server inside the extension and communicate via a named pipe (Windows) or UNIX domain socket (non-Windows)
			activateMockDebug(context, new MockDebugAdapterNamedPipeServerDescriptorFactory());
			break;

		case 'external': default:
			// run the debug adapter as a separate process
			activateMockDebug(context, new DebugAdapterExecutableFactory());
			break;

		case 'inline':
			// run the debug adapter inside the extension and directly talk to it
			activateMockDebug(context);
			break;
	}

	let remoteFsProvider: RemoteFileSystemProvider | undefined;

	context.secrets.get("remoteAuthToken").then(token => {
		if (token) {
			remoteFsProvider = new RemoteFileSystemProvider(apiBaseUrl, token);
			context.subscriptions.push(
				vscode.workspace.registerFileSystemProvider('remote', remoteFsProvider, {
					isReadonly: true,
					isCaseSensitive: true
				})
			);
		}
	});

 const provider2 = new CudaQCodeLensProvider();

  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider(
      [{ language: "python" }, { language: "cpp" }],
      provider2
    )
  );

context.subscriptions.push(
    vscode.commands.registerCommand(
      "quantagStudio.cudaq.runKernel",
      async (args: { kernelName: string; docUri: string }) => {
        try {
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.parse(args.docUri));
          const sourceCode = doc.getText();

          // Convert source to base64
          const srcB64 = Buffer.from(sourceCode, "utf-8").toString("base64");

          // Settings from package.json (workspace config)
          const target = vscode.workspace.getConfiguration("quantagStudio").get<string>("cudaqTarget") 
                          || "qpp-cpu";

          // Call microservice
          const response = await fetch(Config["cudaq.run"], {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              source_b64: srcB64,
              lang: doc.languageId,   // "python" or "cpp"
              kernel: args.kernelName,
              target,
              shots: 1000
            })
          });

          if (!response.ok) {
            const text = await response.text();
            throw new Error("Service error " + response.status + ": " + text);
          }

          const payload = await response.json();

          if (payload.counts) {
            log("CUDA-Q result: " + JSON.stringify(payload.counts));
          } else if (payload.statevector_amplitudes) {
            log("CUDA-Q statevector returned (" + payload.statevector_amplitudes.length + " amps)");
          } else {
            log("CUDA-Q run completed.");
          }

        } catch (err: any) {
          log("CUDA-Q call failed: " + err.message);
        }
      }
    )
  );

	context.subscriptions.push(
		vscode.commands.registerCommand("remoteFiles.openRemote", async () => {
			const token = await context.secrets.get("remoteAuthToken");

			if (!token) {
				vscode.window.showErrorMessage("Not logged in. Please run Google Login first.");
				return;
			}

			if (!remoteFsProvider) {
				// Safety net: register provider now
				remoteFsProvider = new RemoteFileSystemProvider(apiBaseUrl, token);
				context.subscriptions.push(
					vscode.workspace.registerFileSystemProvider('remote', remoteFsProvider, {
						isReadonly: true,
						isCaseSensitive: true
					})
				);
			}

			vscode.workspace.updateWorkspaceFolders(
				0,
				0,
				{ uri: vscode.Uri.parse('remote:/'), name: 'Remote Files' }
			);
		})
	);

	// register CodeLens provider
	context.subscriptions.push(
		vscode.languages.registerCodeLensProvider(
			{ scheme: "file", language: "python" },
			new GuppyCodeLensProvider()
		)
	);
	log("Registered CodeLens provider");

	const langId = "openqasm";
	const provider = vscode.languages.registerHoverProvider(
		{ language: langId, scheme: "file" },
		new QasmHoverProvider()
	);

  	context.subscriptions.push(provider);

	context.subscriptions.push(vscode.commands.registerCommand(
		"quantag.guppy.compileOne",
		async (uri: vscode.Uri, fnName: string) => {
			const cfg = getConfig();
			const doc = await vscode.workspace.openTextDocument(uri);
			const source = doc.getText();

		try {
			const results = await compileGuppyFunctions(
				source,
				[fnName],    // compile only this one
				cfg.formats,
				cfg.apiBase,
				cfg.timeoutMs,
				cfg.insecureTLS
			);
			const ws = vscode.workspace.workspaceFolders?.[0];
			if (!ws) {
				vscode.window.showErrorMessage("Open a workspace to save outputs.");
				return;
			}
			const outRoot = vscode.Uri.joinPath(ws.uri, cfg.outDir);
			const stem = path.parse(uri.fsPath).name;
			await saveArtifacts(results, outRoot, stem);
			vscode.window.showInformationMessage(`Compiled ${fnName} to ${cfg.outDir}/${stem}/`);
		} catch (e: any) {
			vscode.window.showErrorMessage(`Compile failed for ${fnName}: ${e.message || e}`);
		}
	}
	));

	context.subscriptions.push(
		vscode.commands.registerCommand("quantag.studio.viewJobs", async () => {
			await openJobsPanel(context);
		})
	);

context.subscriptions.push(
  vscode.commands.registerCommand("quantagStudio.generateCircuitAI", async () => {
    const prompt = await vscode.window.showInputBox({
      prompt: "Describe the quantum circuit",
      placeHolder: "e.g. create Bell state with 2 qubits"
    });

    if (!prompt) return;
    log("AI prompt: " + prompt);

    try {
      const response = await fetch(Config["ai.generate"], {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          prompt: prompt
        })
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      const result = await response.json();

	  log("Received: " + JSON.stringify(result));

      const qasm = result.qasm; 

      const doc = await vscode.workspace.openTextDocument({
        content: qasm,
        language: "openqasm"
      });

      vscode.window.showTextDocument(doc);

    } catch (err: any) {
      vscode.window.showErrorMessage("AI generation failed: " + err.message);
    }
  })
);

	context.subscriptions.push(
		vscode.commands.registerCommand("quantag.studio.viewNodes", async (nodeUid?: string) => {
			await openNodesPanel(context, nodeUid);
		})
	);

	// compileAllInFile command
	context.subscriptions.push(vscode.commands.registerCommand("quantag.guppy.compileAllInFile",
		async (uri: vscode.Uri) => {
		const cfg = getConfig();
		const doc = await vscode.workspace.openTextDocument(uri);
		const source = doc.getText();

		// detect again to ensure fresh list
		let fns: DetectFnInfo[] = [];
		try {
			fns = await detectFromBackend(source, cfg.apiBase, cfg.timeoutMs, cfg.insecureTLS);
		} catch (e: any) {
			vscode.window.showErrorMessage(`Detect failed: ${e.message || e}`);
			return;
		}
		const names = fns.map(f => f.name);
		if (!names.length) { vscode.window.showInformationMessage("No @guppy functions found."); return; }

		try {
		const resp = await compileGuppyFunctions(
			source,
			names,
			cfg.formats,
			cfg.apiBase,
			cfg.timeoutMs,
			cfg.insecureTLS
		);

	const results = (resp as any).results ?? resp as Record<string, Record<string, string>>;

	const ws = vscode.workspace.workspaceFolders?.[0];
	if (!ws) {
		vscode.window.showErrorMessage("Open a workspace to save outputs.");
		return;
	}

	const outRoot = vscode.Uri.joinPath(ws.uri, cfg.outDir);
	const stem = path.parse(uri.fsPath).name;

	await saveArtifacts(results, outRoot, stem);

	vscode.window.showInformationMessage(
		`Compiled ${names.length} function(s) → saved under ${cfg.outDir}/${stem}/`
	);
	} catch (e: any) {
	vscode.window.showErrorMessage(`Compile failed: ${e.message || e}`);
	}

    })
  );

	context.subscriptions.push(
		vscode.commands.registerCommand("quantagStudio.show3dVisualizer", async () => {
		// Step 1: Read QASM from active file BEFORE opening WebView
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
		vscode.window.showErrorMessage("No active editor");
		return;
		}

		const qasm = editor.document.getText();

		// Step 2: Transpile using cloud API
		let circuitJson;
		try {
			const qasmB64 = Buffer.from(qasm, "utf-8").toString("base64");
			const response = await fetch(Config["transpile"], {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
				qasm_b64: qasmB64,
				opt: 3
				})
			});

			if (!response.ok) {
				const text = await response.text();
				throw new Error("Transpile failed: " + response.status + ": " + text);
			}

			circuitJson = await response.json();

		} catch (err: any) {
			vscode.window.showErrorMessage("Failed to transpile: " + err.message);
			return;
		}

		// Step 3: Open the WebView panel
		const panel = vscode.window.createWebviewPanel(
		"quantumVisualizer",
		"3D Quantum Circuit Visualizer",
		vscode.ViewColumn.Two,
		{
			enableScripts: true,
			retainContextWhenHidden: true
		}
		);

		panel.webview.html = getWebviewVisualizerHtml(context, panel);

		// Step 4: Send the circuit data to the WebView
		setTimeout(() => {
		panel.webview.postMessage({
			type: "renderCircuit",
			data: circuitJson
		});
		}, 500);
	})
	);


 async function optimizeQasmCommandBQSKit() {
  // Step 1: Read QASM from active file
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showErrorMessage("No active editor");
    return;
  }

  const qasm = editor.document.getText();
  if (!qasm) return;

  const qasmB64 = Buffer.from(qasm, "utf-8").toString("base64");

  // type=0 for BQSKit, others reserved
  const optimizerType = 0;

  try {
	log("Send optimize request to " + Config["bqskit.optimize"]);
    const response = await fetch(Config["bqskit.optimize"], {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: optimizerType, src: qasmB64 }),
    });

    if (!response.ok) {
      const text = await response.text();
      log("Optimize failed: " + response.status + ": " + text);
    }

    const result: any = await response.json();
    if (!result || typeof result.status !== "number") {
      log("Bad JSON response from optimizer.");
    }

    if (result.status !== 0) {
      log("Optimizer returned nonzero status: " + result.status);
    }

    if (typeof result.src !== "string" || result.src.length === 0) {
      log("Optimizer returned empty src.");
    }

    const optimizedQasm = Buffer.from(result.src, "base64").toString("utf-8");
	log(optimizedQasm);

    const newDoc = await vscode.workspace.openTextDocument({
      content: optimizedQasm,
      language: "qasm",
    });
    vscode.window.showTextDocument(newDoc);
    vscode.window.showInformationMessage("QASM optimized using BQSKit.");

  } catch (err: any) {
    vscode.window.showErrorMessage("Optimization failed: " + (err?.message || String(err)));
  }
}


  context.subscriptions.push(
    vscode.commands.registerCommand('quantagStudio.optimizeQasmPyZX', optimizeQasmCommandPyZX),
    vscode.commands.registerCommand('quantagStudio.renderQasmPyZX', renderQasmCommandPyZX),
	vscode.commands.registerCommand('quantagStudio.optimizeBQSkit', optimizeQasmCommandBQSKit),
	vscode.commands.registerCommand('quantagStudio.qecCircuitTransform', qecCircuitTransformCommand)
  );


	context.subscriptions.push(vscode.commands.registerCommand("quantagStudio.logout", async () => {
			await context.secrets.delete("remoteAuthToken");
			statusBarItem.text = "Quantag: Not Logged In";
			statusBarItem.show();

			vscode.window.showInformationMessage("Logged out successfully.");

			const folders = vscode.workspace.workspaceFolders || [];
			const remoteIndex = folders.findIndex(f => f.uri.scheme === "remote");

			if (remoteIndex !== -1) {
				vscode.workspace.updateWorkspaceFolders(remoteIndex, 1);
			}
		})
	);

	// === Register Quantag Studio Google Auth Command ===
	context.subscriptions.push(
		vscode.commands.registerCommand("quantagStudio.authWithGoogle", async () => {
			await authWithGoogle(context);
		})
	);

	statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
	statusBarItem.command = "quantagStudio.authWithGoogle";
	statusBarItem.tooltip = "Quantag Studio Google Auth";
	context.subscriptions.push(statusBarItem);

	statusBarItem.text = "Quantag Studio";
	statusBarItem.show();

	updateLoginStatusBar(context); 
}

export function deactivate() {
	// nothing to do
}


async function optimizeQasmCommandPyZX() {
	// Step 1: Read QASM from active file 
	const editor = vscode.window.activeTextEditor;
	if (!editor) {
		vscode.window.showErrorMessage("No active editor");
		return;
	}

	const qasm = editor.document.getText();
    if (!qasm) return;
    const qasmB64 = Buffer.from(qasm, "utf-8").toString("base64");

  try {
		const response = await fetch(Config["pyzx.optimize"], {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ qasm: qasmB64 }),
		});

		if (!response.ok) {
			const text = await response.text();
			throw new Error("Optimize failed: " + response.status + ": " + text);
		}

		const result = await response.json();
		const optimizedQasm = Buffer.from(result.qasm, "base64").toString("utf-8");

		const newDoc = await vscode.workspace.openTextDocument({
			content: optimizedQasm,
			language: "qasm"
		});
		vscode.window.showTextDocument(newDoc);
		vscode.window.showInformationMessage("QASM optimized using PyZX.");
  } catch (err: any) {
    vscode.window.showErrorMessage("Optimization failed: " + err.message);
  }
}

function detectQasmType(qasmSource: string): number {
	/**
	 * Detects whether the given source is OpenQASM 2 or 3.
	 * Returns:
	 *   0 → QASM 2
	 *   1 → QASM 3
	 *  -1 → Unknown / not QASM
	 */
	if (!qasmSource) return -1;

	const text = qasmSource.trim();

	// Normalize line endings and remove comments
	const clean = text
		.replace(/\r/g, "")
		.replace(/\/\/.*$/gm, "")
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.trim();

	// Direct header match
	if (/^OPENQASM\s+3(\.0)?\s*;/i.test(clean)) return 1;
	if (/^OPENQASM\s+2(\.0)?\s*;/i.test(clean)) return 0;

	// Heuristics
	if (/\binclude\s+"stdgates\.inc"/i.test(clean)) return 1;
	if (/\bqubit\s*\[/i.test(clean)) return 1;     // QASM 3 allows qubit arrays
	if (/\bqubit\s+[a-zA-Z_]/i.test(clean)) return 1;
	if (/\bif\s*\(.*==\s*(true|false)\)/i.test(clean)) return 1; // QASM 3 boolean if
	if (/\bcreg\b|\bqreg\b/i.test(clean)) return 0;               // QASM 2 register syntax
	if (/\bmeasure\s+[a-zA-Z_]+\s*->\s*[a-zA-Z_]+/i.test(clean)) return 0;

	return -1; // could not decide
}


async function renderQasmCommandPyZX() {
	// Step 1: Read QASM from active file 
	const editor = vscode.window.activeTextEditor;
	if (!editor) {
		vscode.window.showErrorMessage("No active editor");
		return;
	}

	const qasm = editor.document.getText();
	if (!qasm) {
		vscode.window.showErrorMessage("File is empty");
		return;
	}

	// Encode source to base64
	const srcB64 = Buffer.from(qasm, "utf-8").toString("base64");

	// Detect type from file extension
	const srcType = detectQasmType(qasm);
	const url = Config["pyzx.render2"];
    log(`srcType = ${srcType} url = ${url}`);
	try {
		const response = await fetch(url, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ src: srcB64, type: srcType }),
		});

		if (!response.ok) {
			const text = await response.text();
			throw new Error(`Render failed (${response.status}): ${text}`);
		}

		const result = await response.json();
		const imageB64 = result.image;

		if (!imageB64) {
			throw new Error("No image returned from backend");
		}

		const panel = vscode.window.createWebviewPanel(
			"qasmDiagram",
			"QASM Diagram",
			vscode.ViewColumn.Beside,
			{ enableScripts: true }
		);

		panel.webview.html = `
		<!DOCTYPE html>
		<html>
		<head>
			<style>
				body {
					margin: 0;
					background: #1e1e1e;
					display: flex;
					justify-content: center;
					align-items: center;
					height: 100vh;
				}
				img {
					max-width: 100%;
					max-height: 100%;
				}
			</style>
		</head>
		<body>
			<img src="data:image/png;base64,${imageB64}" />
		</body>
		</html>`;
	} catch (err: any) {
		vscode.window.showErrorMessage("Rendering failed: " + err.message);
	}
}

async function qecCircuitTransformCommand() {
	const editor = vscode.window.activeTextEditor;
	if (!editor) {
		vscode.window.showErrorMessage("No active editor");
		return;
	}

	const qasm = editor.document.getText();
    if (!qasm) return;

	const panel = vscode.window.createWebviewPanel(
		'qecTransform',
		'QEC Transform Settings',
		vscode.ViewColumn.Two, // Open to the side
		{ enableScripts: true }
	);

	panel.webview.html = getQecWebviewHtml();

	panel.webview.onDidReceiveMessage(async (message) => {
		if (message.command === 'submit') {
			try {
				vscode.window.showInformationMessage(`Transforming QASM using ${message.qec_code}...`);
				
				const qasmB64 = Buffer.from(qasm, "utf-8").toString("base64");
				const response = await fetch(Config["qec.transform"], {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ 
						qasm: qasmB64,
						qec_code: message.qec_code,
						output_type: message.output_type,
						noise_prob: message.noise_prob
					}),
				});

				if (!response.ok) {
					const text = await response.text();
					throw new Error("Transform failed: " + response.status + ": " + text);
				}

				const result = await response.json();
				const transformedContent = Buffer.from(result.qasm, "base64").toString("utf-8");

				const newDoc = await vscode.workspace.openTextDocument({
					content: transformedContent,
					language: message.output_type === "dem" ? "plaintext" : "qasm"
				});
				vscode.window.showTextDocument(newDoc);
				vscode.window.showInformationMessage(`QASM transformed using QEC (${message.qec_code}).`);
				
				// Optional: Close the panel after generation
				panel.dispose(); 
			} catch (err: any) {
				vscode.window.showErrorMessage("Transform failed: " + err.message);
			}
		}
	});
}

function getQecWebviewHtml() {
	return `
	<!DOCTYPE html>
	<html lang="en">
	<head>
		<meta charset="UTF-8">
		<meta name="viewport" content="width=device-width, initial-scale=1.0">
		<title>QEC Transform</title>
		<style>
			body { 
				font-family: var(--vscode-font-family); 
				color: var(--vscode-editor-foreground); 
				background-color: var(--vscode-editor-background); 
				padding: 20px; 
			}
			.container { 
				max-width: 600px; 
				margin: 0 auto; 
				display: flex; 
				flex-direction: column; 
				gap: 20px; 
			}
			h2 {
				font-weight: normal;
				margin-bottom: 0px;
				border-bottom: 1px solid var(--vscode-panel-border);
				padding-bottom: 10px;
			}
			label { 
				font-weight: 600; 
				margin-bottom: 6px; 
			}
			select, input[type="number"], button { 
				background: var(--vscode-input-background); 
				color: var(--vscode-input-foreground); 
				border: 1px solid var(--vscode-input-border); 
				padding: 8px; 
				border-radius: 4px; 
				font-family: inherit; 
				font-size: 14px; 
			}
			select:focus, input:focus {
				outline: 1px solid var(--vscode-focusBorder);
				border-color: var(--vscode-focusBorder);
			}
			button { 
				background: var(--vscode-button-background); 
				color: var(--vscode-button-foreground); 
				border: none; 
				cursor: pointer; 
				padding: 10px 14px; 
				font-weight: bold; 
				margin-top: 10px; 
				align-self: flex-start;
			}
			button:hover { 
				background: var(--vscode-button-hoverBackground); 
			}
			.form-group { 
				display: flex; 
				flex-direction: column; 
			}
			.desc { 
				font-size: 12px; 
				color: var(--vscode-descriptionForeground); 
				margin-top: 6px; 
			}
			.slider-container { 
				display: flex; 
				align-items: center; 
				gap: 15px; 
			}
			input[type="range"] {
				flex-grow: 1;
				accent-color: var(--vscode-button-background);
			}
			#noiseVal { 
				width: 70px; 
				text-align: center; 
			}
		</style>
	</head>
	<body>
		<div class="container">
			<h2>Quantum Error Correction (QEC)</h2>
			<div class="desc" style="margin-top: 0;">Configure parameters to transform the active QASM circuit.</div>
			
			<div class="form-group">
				<label for="qecCode">QEC Code</label>
				<select id="qecCode">
					<option value="steane">Steane (7-qubit)</option>
					<option value="surface_d3" selected>Surface (d=3)</option>
					<option value="surface_d5">Surface (d=5)</option>
					<option value="repetition">Repetition</option>
				</select>
				<div class="desc">Select the error correction code geometry to apply to your circuit.</div>
			</div>

			<div class="form-group">
				<label for="outputType">Output Type</label>
				<select id="outputType">
					<option value="physical_circuit">Physical Circuit (QASM)</option>
					<option value="dem" selected>Detector Error Model (DEM)</option>
				</select>
				<div class="desc">Choose whether to output the physical circuit with ancillas or the raw Stim error model (DEM) for decoders.</div>
			</div>

			<div class="form-group">
				<label for="noiseProb">Noise Probability (Depolarization)</label>
				<div class="slider-container">
					<input type="range" id="noiseSlider" min="0" max="0.1" step="0.001" value="0.001">
					<input type="number" id="noiseVal" value="0.001" min="0" max="1" step="0.001">
				</div>
				<div class="desc">The depolarizing error rate applied to physical gates. DEM generation requires > 0.</div>
			</div>

			<button id="submitBtn">Transform Circuit</button>
		</div>

		<script>
			const vscode = acquireVsCodeApi();
			
			const slider = document.getElementById('noiseSlider');
			const input = document.getElementById('noiseVal');
			
			slider.addEventListener('input', () => input.value = slider.value);
			input.addEventListener('input', () => slider.value = input.value);

			document.getElementById('submitBtn').addEventListener('click', () => {
				const qecCode = document.getElementById('qecCode').value;
				const outputType = document.getElementById('outputType').value;
				const noiseProb = parseFloat(input.value) || 0;

				vscode.postMessage({
					command: 'submit',
					qec_code: qecCode,
					output_type: outputType,
					noise_prob: noiseProb
				});
			});
		</script>
	</body>
	</html>
	`;
}


function getWebviewVisualizerHtml(context: vscode.ExtensionContext, panel: vscode.WebviewPanel): string {
  const webview = panel.webview;

  const script = (name: string) =>
    webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'media', name)).toString();

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>QPU Visualizer</title>
  <style>
    body { margin:0; overflow:hidden; background:#0b0d10; color:#e5e7eb; font-family:sans-serif; }
    canvas { display: block; }
  </style>
  <script type="module">
    import * as THREE from "${script("three.module.js")}";
    import { OrbitControls } from "${script("OrbitControls.js")}";
    import { initViewer, setGateLibrary, renderFromData } from "${script("qpu_viewer.js")}";
    import { renderQPU } from "${script("render_default.js")}";

    const ctx = initViewer(THREE, OrbitControls, renderQPU);
    await setGateLibrary("${script("gate_lib_default.js")}", ctx);

    window.addEventListener('message', event => {
      const msg = event.data;
      if (msg?.type === 'renderCircuit') {
        ctx.currentData = msg.data;
        renderFromData(ctx, msg.data);
      }
    });
  </script>
</head>
<body></body>
</html>
  `;
}



function getActiveQasmText(): string | undefined {
	log("getActiveQasmText");
	const editor = vscode.window.activeTextEditor;
	if (!editor) {return;}
	log("getActiveQasmText 1");
	const document = editor.document;
	if (document.languageId !== 'openqasm') {return;}
	log("getActiveQasmText 2");
	return document.getText();
}

async function transpileQasm(apiBaseUrl: string, qasm: string, backend: string): Promise<any> {
  const qasmB64 = Buffer.from(qasm, 'utf-8').toString('base64');

  const response = await fetch(`${apiBaseUrl}/transpile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      qasm_b64: qasmB64,
      backend: backend,
      opt: 3
    })
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Transpile failed: ${response.status}: ${text}`);
  }

  return await response.json();
}


async function authWithGoogle(context: vscode.ExtensionContext) {
	const loginToken = crypto.randomUUID(); // или shortid или base64

	const url = `${AUTH_START_URL}?login_token=${loginToken}`;
	vscode.env.openExternal(vscode.Uri.parse(url));

    vscode.window.showInformationMessage("Please complete login in your browser...");
    const status = vscode.window.setStatusBarMessage("Waiting for Google login...");

    let token: string | undefined = undefined;
    const maxAttempts = 10;
    let attempts = 0;

    while (attempts++ < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, AUTH_POLL_INTERVAL));

        try {
            const res = await fetch(`${AUTH_CHECK_URL}?login_token=${loginToken}`, {
                method: 'GET'
            });

            if (res.status === 200) {
                const json = await res.json();
                token = json.token;
                break;
            }
        } catch (err) {
            console.error("Polling error", err);
        }
    }

    status.dispose();

    if (token) {
        await context.secrets.store("remoteAuthToken", token);
        vscode.window.showInformationMessage("Google login successful.");
		console.info("Google login successful!");

		        // === Decode token and call backend ===
        const payload = parseJwt(token);
        const google_id = payload?.sub;   // Google unique user ID
        const email = payload?.email;

        if (google_id && email) {
            try {
                const resp = await fetch(Config["getuser.by_googleid"], {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ google_id, email })
                });

                if (resp.ok) {
                    const user = await resp.json();
					const uid = user.uid?.toString();
					if (uid) {
						await context.secrets.store("internalUserId", uid);
						console.info("Bound internal user:", uid);
						vscode.window.showInformationMessage(`Logged in as internal user ${uid}`);
						setUserID(uid);
            		}
                    console.info("Bound internal user:", user);
                    vscode.window.showInformationMessage(`Logged in as ${user.uid}`);
                    // optionally store UID for later
                    await context.secrets.store("internalUserId", user.uid.toString());
                } else {
                    console.error("Failed to bind GoogleID:", await resp.text());
                }
            } catch (err) {
                console.error("Error calling getuser_by_googleid:", err);
            }
        }
    } else {
        vscode.window.showErrorMessage("Login timeout. Please try again.");
    }

    updateLoginStatusBar(context);
}

async function getConfigForUser(userId: string): Promise<void> {
    try {
        const resp = await fetch(Config["get.config"], {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ user_id: userId })
        });

        if (!resp.ok) {
            const txt = await resp.text();
            throw new Error(`get_config failed: ${resp.status} ${txt}`);
        }

        const newCfg = await resp.json();
        updateConfig(newCfg);

        console.info("Config updated for user", userId, newCfg);
    } catch (err: any) {
        console.error("Error in getConfigForUser:", err.message || err);
    }
}
function updateLoginStatusBar(context: vscode.ExtensionContext) {
    console.log("Calling updateLoginStatusBar");
	const isWeb = vscode.env.uiKind === vscode.UIKind.Web;
	if(isWeb) {
		return;
	}

    Promise.all([
        context.secrets.get("remoteAuthToken"),
        context.secrets.get("internalUserId")
    ]).then(([token, userId]) => {

        let email: string | null = null;

        if (token) {
            const payload = parseJwt(token);
            email = payload?.email || null;
        }

        if (email && userId) {
            statusBarItem.text = `Quantag: ${email} (uid=${userId})`;
			getConfigForUser(userId);
			setUserID(userId);

        } else if (email) {
            statusBarItem.text = `Quantag: ${email}`;
        } else if (token) {
            statusBarItem.text = "Quantag: Logged In";
        } else {
            statusBarItem.text = "Quantag: Not Logged In";
        }

        statusBarItem.show();
    });
}



class DebugAdapterExecutableFactory implements vscode.DebugAdapterDescriptorFactory {
	// The following use of a DebugAdapter factory shows how to control what debug adapter executable is used.
	// Since the code implements the default behavior, it is absolutely not neccessary and we show it here only for educational purpose.

	createDebugAdapterDescriptor(_session: vscode.DebugSession, executable: vscode.DebugAdapterExecutable | undefined): ProviderResult<vscode.DebugAdapterDescriptor> {
		// param "executable" contains the executable optionally specified in the package.json (if any)
		// use the executable specified in the package.json if it exists or determine it based on some other information (e.g. the session)
		if (!executable) {
			const command = "absolute path to my DA executable";
			const args = [
				"some args",
				"another arg"
			];
			const options = {
				cwd: "working directory for executable",
				env: { "envVariable": "some value" }
			};
			executable = new vscode.DebugAdapterExecutable(command, args, options);
		}

		// make VS Code launch the DA executable
		return executable;
	}
}



/**
 * The debugger host from config.json, with the old debugger servers replaced by the
 * current one: the program files are uploaded to BACKEND_URL, and QSCore reads them from
 * its own disk, so it has to be the QSCore of the same server.
 */
function currentDebugHost(host: string): string {
	if (LEGACY_DEBUG_HOSTS.includes(host.trim().toLowerCase())) {
		log(`config.json names the old debugger server ${host}; using ${DEBUG_SERVER_HOST}`);
		return DEBUG_SERVER_HOST;
	}
	return host;
}

class MockDebugAdapterServerDescriptorFactory implements vscode.DebugAdapterDescriptorFactory {
	private server?: Net.Server;
	private config: any;

	private debugServerName: string  = DEBUG_SERVER_HOST;
	private debugServerPort: number = DEBUG_SERVER_PORT;

	private runServerName: string  = DEBUG_SERVER_HOST;
	private runServerPort: number = DEBUG_SERVER_PORT;

	constructor() {
		this.loadConfig(); // Load config when the factory is created
	  }

	private async loadConfig() {
		log("loadConfig(): delegating to tools.readConfig()");
		try {
			const cfg = await readConfig();   
			this.config = cfg || {};
			this.parseBackendConfig();        
			log("Loaded config via tools.readConfig()");
		} catch (err: any) {
			log("Failed to load config via tools.readConfig(): " + (err?.message || String(err)));
			this.config = {};
		}
	}

	private parseBackendConfig() {
		const debugServerEntry = this.config?.debug?.server;

		if (debugServerEntry && typeof debugServerEntry === "string") {
			const [server, portStr] = debugServerEntry.split(':');

			if (server && portStr) {
				this.debugServerName = currentDebugHost(server);
				var _port = parseInt(portStr, 10);
				
				if (isNaN(_port)) {
					log('Invalid port value in backend configuration. Using default');
					this.debugServerPort = DEBUG_SERVER_PORT; // Reset if port is invalid
				} else {
					this.debugServerPort = _port;
					log(`Parsed debugServerName: ${this.debugServerName}, port: ${this.debugServerPort}`);
				}
			}
		} 

		const runServerEntry = this.config?.run?.server;
		if (runServerEntry && typeof runServerEntry === "string") {
			const [server2, portStr2] = runServerEntry.split(':');

			if (server2 && portStr2) {
				this.runServerName = currentDebugHost(server2);
				var _port2 = parseInt(portStr2, 10);
				
				if (isNaN(_port2)) {
					log('Invalid run port value in backend configuration. Using default');
					this.runServerPort = DEBUG_SERVER_PORT; // Reset if port is invalid
				} else {
					this.runServerPort = _port2;
					log(`Parsed runServerName: ${this.runServerName}, port: ${this.runServerPort}`);
				}
			}
		} 
	}

	async createDebugAdapterDescriptor(session: vscode.DebugSession, executable: vscode.DebugAdapterExecutable | undefined): Promise<vscode.ProviderResult<vscode.DebugAdapterDescriptor>> {
		if (!this.server) {
			// start listening on a random port
			this.server = Net.createServer(socket => {
				const session = new MockDebugSession(workspaceFileAccessor);
				session.setRunAsServer(true);
				session.start(socket as NodeJS.ReadableStream, socket);
			}).listen(0);
		}

		this.loadConfig();
		// Write to output.
		log("Starting OpenQASM debugging session..");
		const version = vscode.extensions.getExtension('QuantagITSolutionsGmbH.quantag-studio')?.packageJSON.version
		log("Extension version: v" + version);

		setSessionID(session.id);
		log("SessionId: " + session.id + ", UserID: " + getUserID());

		if (vscode.env.uiKind === vscode.UIKind.Web) {
			// Studio workspace: the debugger runs next to the files and reads them in place
			log("Web mode: nothing is uploaded");
		} else {
			// Desktop: upload the program, its local dependencies and its data files; a
			// failed upload stops the session (VS Code shows the error)
			try {
				await uploadProjectFiles(session.id, session.configuration.program, session.configuration.projectRoot);
			} catch (error: any) {
				log("Debug session not started: " + (error?.message ?? error));
				throw error;
			}
		}

		log("Starting quantum debug session with "+this.debugServerName+":"+this.debugServerPort);
		return new vscode.DebugAdapterServer(this.debugServerPort, this.debugServerName);
	}

	dispose() {
		if (this.server) {
			this.server.close();
		}
	}
}

class MockDebugAdapterNamedPipeServerDescriptorFactory implements vscode.DebugAdapterDescriptorFactory {
	private server?: Net.Server;
	createDebugAdapterDescriptor(session: vscode.DebugSession, executable: vscode.DebugAdapterExecutable | undefined): vscode.ProviderResult<vscode.DebugAdapterDescriptor> {
		if (!this.server) {
			// start listening on a random named pipe path
			const pipeName = randomBytes(10).toString('utf8');
			const pipePath = platform === "win32" ? join('\\\\.\\pipe\\', pipeName) : join(tmpdir(), pipeName);

			this.server = Net.createServer(socket => {
				const session = new MockDebugSession(workspaceFileAccessor);
				session.setRunAsServer(true);
				session.start(<NodeJS.ReadableStream>socket, socket);
			}).listen(pipePath);
		}

		// make VS Code connect to debug server
		return new vscode.DebugAdapterNamedPipeServer(this.server.address() as string);
	}

	dispose() {
		if (this.server) {
			this.server.close();
		}
	}
}