# CuteForms integration contracts (experimental v1)

Use relative imports with .ts extension. Node fs sync, absolute paths; errors throw Error. Only Main. Manifest and binding examples and naming exactly AGENTS.md. See protocol/specification.md for signatures. Shared interfaces below are named exports.

packages/ui-xml/index.ts
- type Widget = {name:string, className:string, x:number,y:number,width:number,height:number,text:string,enabled:boolean,visible:boolean,checked:boolean,editable:boolean}
- parseUi(xml:string): Widget[] (root first, root and unsupported/layout managed widgets editable=false)
- addWidget(xml:string, widget:Widget):string
- updateWidget(xml:string,name:string,patch:Partial<Widget>):string
- deleteWidget(xml:string,name:string):string
- registry: Record<string,{width:number,height:number,text:string,signal:string|null,params:string[],properties:string[]}> (params e.g. ["checked: boolean"], properties names e.g. text, enabled, visible; geometry/name implicit)
packages/core/index.ts
- type Binding={widget:string,signal:string,handler:string}
- type Project={root:string,name:string,entrypoint:string,ui:string,events:string,widgets:Widget[],bindings:Binding[]} (paths absolute)
- loadProject(root:string):Project validates except TS handlers, ensures write paths safe including src/Main.ts, src/generated, dist
- ensureHandler(root:string,widget:string,signal?:string):HandlerLocation wraps Bun adapter (resolve signal shorthand/default in core)
- validate(root:string):Project calls loadProject then adapter.validateHandlers
- generate(root:string):void calls validate then adapter.generate
- renameWidget(root:string,oldName:string,newName:string):void edits UI + events on disk and regenerates, preflight and rollback. IDE must require clean saved buffers for disk operations.
backends/bun/adapter/index.ts (imports type Project only from core, registry from ui-xml)
- export const adapter with synchronous methods validateHandlers(project:Project):void, generate(project:Project):void, ensureHandler(project:Project,widget:string,signal:string):HandlerLocation. Export type HandlerLocation={file:string,line:number,column:number,created:boolean} absolute, zero-based UTF16. ensureHandler owns binding writes and regeneration. Generate src/generated/Main.generated.ts exporting form, getText/setText, getEnabled/setEnabled etc on applicable controls. SDK copied into generated directory. User src/Main.ts has import { form } from "./generated/Main.generated"; src/start.ts starts dispatch (adapter supplies content via export const entrySource:string). Default handler btnRun_Click.
packages/cli/index.ts (Bun entry point) and packages/cli/project.ts (Node compatible, exports createProject(root:string):void scaffold btnRun, src/Main.ts with import, calls generate, entrySource as above). CLI executable root qtf. QTF_HOST or repo build/qtf-host and sibling qtf-preview UI. Published dist/<name>/<name> with resources/Main.ui Main.events.json runtime/backend. IDE calls CLI via explicit command only or imports project.ts/core. The VSIX embeds scaffolding and editor tooling. Run and Preview require the separate CLI installation. No mandatory external dependencies for generated projects.
