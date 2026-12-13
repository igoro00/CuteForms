# CuteForms integration contracts (experimental v1)

Use relative imports with .ts extension. Node fs sync, absolute paths; errors throw Error. Only Main. Manifest and binding examples and naming exactly AGENTS.md. See protocol/specification.md for signatures. Shared interfaces below are named exports.

packages/ui-xml/index.ts
- type Widget = {name:string, className:string, x:number,y:number,width:number,height:number,text:string,enabled:boolean,visible:boolean,checked:boolean,editable:boolean,window?:WindowProperties}
- updateWindow(xml:string,patch:Partial<WindowProperties>):string edits the absolute QWidget root's windowTitle, width, height, minimumWidth, minimumHeight, maximumWidth and maximumHeight. Geometry and minimums are limited to 4096 logical pixels, maximums to Qt's 16777215. Native preview render JSON also includes windowTitle.
- parseUi(xml:string): Widget[] (root first, root and unsupported/layout managed widgets editable=false)
- addWidget(xml:string, widget:Widget):string
- updateWidget(xml:string,name:string,patch:Partial<Widget>):string
- deleteWidget(xml:string,name:string):string
- registry: Record<string,{width:number,height:number,text:string,signal:string|null,params:string[],properties:string[]}> (params e.g. ["checked: boolean"], properties names e.g. text, enabled, visible; geometry/name implicit)
packages/core/index.ts
- type Binding={widget:string,signal:string,handler:string}
- type Project={root:string,name:string,entrypoint:string,ui:string,events:string,widgets:Widget[],bindings:Binding[]} (paths absolute)
- loadProject(root:string):Project validates except TS handlers, ensures write paths safe including src/Main.ts, src/generated, dist
- readProject(root:string):Project checks structure and paths but retains broken links. inspectProject(root) returns `{ project, issues, active }`. Each issue identifies the original binding, kind (orphan, signal, missing, signature) and message. Only `active` omits broken links. prepareRun generates the active registry for a development launch.
- syncFormTypes(root,file,xml?) validates the live XML only for the manifest's form path. Omitting XML restores the disk version. The Bun adapter updates only the typed form and its SDK dependency, independently of callback source and dispatch generation.
- ensureHandler(root:string,widget:string,signal?:string,restore?:boolean):HandlerLocation resolves signal shorthand/default. Explicit restore requires a missing export and retains the logical handler ID. disconnectHandler removes a single specified binding without touching source.
- validate(root:string):Project rejects all unresolved issues. Build, publication and explicit generation remain strict.
- generate(root:string):void calls validate then adapter.generate
- prepareRename(root,oldName,newName,reconnect?) returns a reference count and commit(updateReferences?). Source edits require explicit consent. Reconnection only targets a compatible unbound widget. renameWidget is the source-preserving shortcut. IDE requires clean saved buffers for disk operations.
backends/bun/adapter/index.ts (imports types only from core, registry from ui-xml)
- The experimental adapter now reports handlerIssues instead of throwing on the first invalid link. renameReferences plans targeted TypeScript edits; generate and ensureHandler stage changes with rollback. Export type HandlerLocation={file:string,line:number,column:number,created:boolean} absolute, zero-based UTF16. Generate src/generated/Main.generated.ts exporting form, getText/setText, getEnabled/setEnabled etc on applicable controls. SDK copied into generated directory. User src/Main.ts has import { form } from "./generated/Main.generated"; src/start.ts starts dispatch (adapter supplies content via export const entrySource:string).
- New projects: `src/Main.ts` has `export default class Main extends MainForm`. The generated `MainForm` has a readonly member per control, an empty protected `<widget>_<Event>` method per default event and inherits lifecycle methods from the SDK `Form`. A binding `Main.X` resolves to `override X(...)` or to one method decorated with `@events.<widget>.<signalName>`. Source declarations add missing bindings to `Main.events.json` on generate/run; they never remove bindings. The registry creates one instance and binds methods to it. Projects without such a class keep the function-export behaviour (`Main.event_N` or legacy names). No event schema change.
- `dialog.information`, `dialog.warning`, `dialog.error` and `dialog.question` require the optional `messageBox` capability in [wire v1](../protocol/specification.md). Legacy `dialog.message` remains usable with older hosts.
packages/cli/index.ts (Bun entry point) and packages/cli/project.ts (Node compatible, exports createProject(root:string):void scaffold btnRun, src/Main.ts with import, calls generate, entrySource as above). CLI executable root qtf. QTF_HOST or repo build/qtf-host and sibling qtf-preview UI. Published dist/<name>/<name> with resources/Main.ui Main.events.json runtime/backend. IDE calls CLI via explicit command only or imports project.ts/core. The Linux x64 VSIX bundles dist/bin/qtf.mjs and its sibling native executables. Run and Preview use system Bun and Qt; an absolute QTF_CLI can override the bundled CLI.

- Projects may list several forms in `cuteforms.json` (`forms.NAME.ui` = `.../NAME.ui`, `forms.NAME.events`; `startupForm` names one). Each form has `src/NAME.ts` (`export default class NAME extends NAMEForm`), `src/generated/NAME.generated.ts` and `NAME.registry.ts`; handler IDs are `NAME.method`. Core functions take an optional `form` (default: the startup form); `validate`, `generate` and `prepareRun` cover every form. `createForm(root, name)` / `qtf form add NAME` scaffolds a form.
