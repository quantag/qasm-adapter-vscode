# 1.0.45
* Command **Quantag Studio: Start gdb Server** for C programs with QNative circuits: the program is built and started on the server under a gdb server, and the Debug Console shows how to connect any gdb (`gdb -ex "target remote cloud.quantag-it.com:<port>"`) or lldb (`gdb-remote`). QNative's debugger commands (`qbreak`, `qstep`, `qstate`, ...) work there. Only this computer may connect; stopping the session closes the server. Needs QSCore 1.0.32. Launch configurations can set `"gdbServer": true` for the same

# 1.0.44
* C programs with QNative circuits (`.c` with `#include "qarm.h"`): Debug Circuit and Run Circuit buttons, breakpoints. The debugger server builds and runs the program, collects every circuit it runs and steps through their gates with the line of the C program highlighted (the gate's line in a `qarm_gate` table, or the line that ran the circuit); what the program printed is shown in the Debug Console. Needs QSCore 1.0.31 with QNative 1.20 on the server
* Headers included with `#include "..."` from a `.c` program are uploaded with it

# 1.0.43
* The desktop extension uses the new backend server cloud.quantag-it.com: QSCore (debugger) on port 5555, the HTTP services on https://cloud.quantag-it.com:444 by name (`/files`, `/auth`, `/transpile`, `/pyzx`, `/guppy`, `/cudaq`, `/qec` instead of `/api2`, `/api10`, ...; the ones not moved there yet are forwarded to the old server), instead of cryspprod3 / node3
* `config.json` with the old debugger server (`node3.quantag-it.com` or `cryspprod3.quantag-it.com` in `debug.server` / `run.server`) uses cloud.quantag-it.com: the program files are uploaded there, so the debugger must run there too
* The service addresses received after login (`get_config`) that name the old server `cryspprod3.quantag-it.com:444/apiN` use the new server and service names as well
* An invalid port in `debug.server` / `run.server` falls back to 5555 (it was not detected)

# 1.0.42
* README: the samples link points to the public Samples page of Quantag Studio (https://studio.quantag-it.com/samples), where the samples can be browsed and downloaded

# 1.0.41
* Desktop: only the program and what it needs are uploaded to the debugger, not the whole workspace: the program, its local imports and includes (recursively, inside its project root) and the data files listed in `config.json` `files`. `.gitignore`, `exclude` and the usual build and environment folders are respected; limits of 200 files and 10 MB. See "Which files are uploaded" in the README
* Desktop: the session waits for the upload; if it fails or is over the limits, the session does not start and the reason is shown
* The launch configuration carries `projectRoot` and `programRelative`; QSCore 1.0.28 finds the program by it and runs Python from the project root (local imports and relative data paths work)

# 1.0.40
* Published as a new Marketplace extension **QuantagITSolutionsGmbH.quantag-studio** (package name `quantag-studio`, was `openqasm-debug`); commands, settings and the debugger type are unchanged
* The auth token and the user ID are no longer written to the extension log
* Command **Quantag Studio: Show Compiled OpenQASM** (Command Palette): opens the Disassembly view with the OpenQASM compiled from the Python or C++ file; the current QASM instruction is highlighted and stepping moves through the source and the QASM together. Without a debug session it starts debugging the active file first (needs QSCore with source lines for the Disassembly view)

# 1.0.39
* Rebranded extension display name to **Quantag Studio** with a dedicated Quantag Studio icon and updated documentation.

# 1.0.38
* CUDA-Q C++ debugging: Debug/Run buttons and breakpoints for C++ files (.cpp with `#include <cudaq.h>` or `__qpu__`). The kernel is translated to OpenQASM by QSCore (Quantag Studio workspaces with the CUDA-Q C++ toolchain)

# 1.0.37
* Circuit image and HTML are read from local disk (/var/dap/images) when config.json points debug.server to 127.0.0.1 or localhost (Quantag Studio workspaces)

# 1.0.36
* Added QEC Circuit Transform interactive form

# 1.0.35
* Added QEC Circuit Transform api endpoint

# 1.0.34
* Updated QEC Circuit Transform command with interactive UI:
  * Select QEC Code (Steane, Surface, Repetition)
  * Select Output Type (Physical Circuit or DEM)
  * Configurable depolarizing noise probability

# 1.0.33
* Added QEC Circuit Transform command

# 1.0.32
* refresh build

# 1.0.31
* added AI generation of quantum circuits

## 1.0.30
* added CPU Load nad GPU Load in Nodes panel

## 1.0.29
* show number of qubits in JobsPanel

## 1.0.28
* small fix in JobsPanel

## 1.0.27
* copy error message on results copy if job failed

## 1.0.26
* added filename to Jobs Panel

## 1.0.25
* added exec_time in Jobs Panel

## 1.0.24
* added link btween Jobs Panel and Nodes Panel

## 1.0.23
* added nodes panel

## 1.0.22
* updated API in jobsPanels.ts

## 1.0.21
* submit jobs to quantag cloud

## 1.0.20
* added BSQKit optimization


## 1.0.19
* skip file submit for web mode

## 1.0.18
* removed dparamter 'backend' from 3d transpile. now choosen automatically


## 1.0.16
* removed dedicated comamnd to submit job to Zurich Instruments, instead use special config and general Submit


## 1.0.11
* removed dedicated comamnd to submit job to IBMQ, instead use special config and general Submit

## 1.0.10
* openqasm2/3 rendering with PyZX

## 1.0.9
* fixed config parameters mapping


## 1.0.8
* Changed format for submitJob: src, config

## 1.0.6
* Open Jobs panel on Job submit


## 1.0.5
* Jobs managements in VS Code

## 1.0.0
* load workplace/config.json on every debug session

## 0.99.0
* opts params in submitFiles

## 0.95.0
* Fix relative pathes in submit

## 0.94.0
* Dynamic configuration loading

## 0.93.0
* Added python CUDA-Q kernels CodeLens support

## 0.92.0
* Added QASM syntaxis highlightning


## 0.91.0
* Added QASM Hover Provider. Now when you point mouse over agve in .qasm file you will see its explanation


## 0.90.0
* Added support of   Quantinuum [guppy](https://docs.quantinuum.com/guppy/) for guppy functions compilation to HUBR, JSON and STR formats


## 0.89.0
* Added support of   [ZX-Calculum library](https://zxcalculus.com/) for optimization and rendering

## 0.87.0
* Added 3d Circuit visualization

## 0.85.0
* Support of Google Auth and Remote File System

## 0.84.0
* Support of IBM Quantum hardware backend

## 0.82.0
* Using Google Cloud endpoint for OpenQASM to QIR converter

## 0.81.0
* Added OpenQASM to QIR command

## 0.76.0
* decoding results from Zurich Instruments Simulator

## 0.75.0
* added support of Zurich Instruments Simulator

## 0.72.0
* in readme added link to PDF documentation 

## 0.69.0
* delay changed to 1.5s
* added command in Command Palette 'Open Circuit Web' with opening web front end in external browser (after starting debuggin session!)

## 0.68.0
* added 2 sec delay for file uploading to avoid concurent problems

## 0.67.0
* added rendering of pure OpenQASM circuits (earlier only python-based frameworks were rendered)

## 0.64.0
* added command 'Quantag Studio: Render Qiskit Circuit' to render Qiskit circuit within VS Code.
* added command 'Quantag Studio: Render TKET Circuit' to render TKET circuit in external browser

