// Areas where the browser asks the user, stores for them or reaches their devices
import { Counterpart } from "./areas.ts";
import type { Area } from "./areas.ts";

export const SERVICE_AREAS: readonly Area[] = [
  {
    title: "Navigator (language, user agent)",
    globals: /^(Navigator|navigator)$/,
    counterpart: Counterpart.VSCODE,
    members: "env.language env.appName",
    has: "web.navigator.language"
  },
  {
    title: "Web storage",
    globals: /^(Storage|StorageEvent|localStorage|sessionStorage)$/,
    counterpart: Counterpart.VSCODE,
    members: "ExtensionContext.globalState Memento.get Memento.update",
    has: "web.localStorage web.sessionStorage"
  },
  {
    title: "IndexedDB",
    globals: /^(IDB.*|indexedDB)$/,
    counterpart: Counterpart.WEBVIEW,
    note: "Absent from Node; the host has files and node:sqlite"
  },
  {
    title: "Cookies",
    globals: /^(Cookie.*|cookieStore|ExtendableCookieChangeEvent)$/,
    counterpart: Counterpart.NONE
  },
  {
    title: "File system access and origin private file system",
    globals: /^(FileSystem.*Handle|FileSystemWritableFileStream|StorageManager)$/,
    counterpart: Counterpart.VSCODE,
    members: "workspace.fs window.showOpenDialog window.showSaveDialog",
    has: "web.navigator.storage.getDirectory web.showOpenFilePicker web.showSaveFilePicker web.showDirectoryPicker"
  },
  {
    title: "Clipboard",
    globals: /^(Clipboard|ClipboardItem)$/,
    counterpart: Counterpart.VSCODE,
    members: "env.clipboard",
    has: "web.navigator.clipboard.readText web.navigator.clipboard.writeText",
    note: "Text only; ClipboardItem (images, HTML) has no VS Code counterpart"
  },
  {
    title: "Drag and drop data",
    globals: /^DataTransfer.*$/,
    counterpart: Counterpart.VSCODE,
    members: "DataTransfer DataTransferItem"
  },
  {
    title: "Notifications",
    globals: /^Notification$/,
    counterpart: Counterpart.VSCODE,
    members: "window.showInformationMessage",
    has: "web.Notification page.Notification"
  },
  {
    title: "Dialogs and opening URLs",
    globals: /^(alert|confirm|prompt|open)$/,
    counterpart: Counterpart.VSCODE,
    members: "window.showWarningMessage window.showInputBox env.openExternal",
    has: "web.open page.open",
    note: "alert, confirm and prompt block, so they are not offered"
  },
  {
    title: "Credentials, passkeys and login",
    globals: /^(Credential|CredentialsContainer|PublicKeyCredential|DigitalCredential|Authenticator.*|NavigatorLogin)$/,
    counterpart: Counterpart.VSCODE,
    members: "authentication.getSession ExtensionContext.secrets",
    note: "Only loosely comparable: VS Code hands out provider sessions"
  },
  {
    title: "Permissions",
    globals: /^(Permissions|PermissionStatus)$/,
    counterpart: Counterpart.WEBVIEW
  },
  {
    title: "Locks",
    globals: /^(Lock|LockManager)$/,
    counterpart: Counterpart.HOST,
    note: "Node 24 has navigator.locks"
  },
  {
    title: "Wake lock",
    globals: /^WakeLock.*$/,
    counterpart: Counterpart.NONE
  },
  {
    title: "Payments",
    globals: /^Payment.*$/,
    counterpart: Counterpart.NONE
  },
  {
    title: "Geolocation",
    globals: /^Geolocation.*$/,
    counterpart: Counterpart.DEVICE_PAGE,
    has: "web.devicePage",
    inProgress: true
  },
  {
    title: "Camera, microphone and capture",
    globals:
      /^(MediaDevices|MediaDeviceInfo|InputDeviceInfo|MediaStream(?!AudioSourceNode|AudioDestinationNode).*|MediaRecorder|BlobEvent|ImageCapture|CanvasCaptureMediaStreamTrack|OverconstrainedError)$/,
    counterpart: Counterpart.DEVICE_PAGE,
    has: "web.devicePage",
    inProgress: true,
    note: "A webview is refused camera and microphone. The device page also offers USB, serial, HID and Bluetooth, which are not in the libraries"
  },
  {
    title: "Audio processing (Web Audio)",
    globals:
      /^(.+Node|AudioContext|BaseAudioContext|OfflineAudio.*|AudioBuffer|AudioListener|AudioParam.*|AudioProcessingEvent|AudioWorklet|PeriodicWave)$/,
    counterpart: Counterpart.WEBVIEW
  },
  {
    title: "Media playback, codecs and tracks",
    globals:
      /^(Media(Capabilities|Encrypted|Error|Key|Metadata|Session|Source).*|SourceBuffer.*|Audio(Data|Decoder|Encoder)|Video.*|Encoded.*Chunk|Image(Decoder|Track.*)|TextTrack.*|VTT.*|TimeRanges|PictureInPicture.*|RemotePlayback)$/,
    counterpart: Counterpart.WEBVIEW
  },
  {
    title: "Speech",
    globals: /^(Speech.*|speechSynthesis)$/,
    counterpart: Counterpart.WEBVIEW,
    note: "Unverified in a webview; recognition is not in the libraries"
  },
  {
    title: "Gamepad",
    globals: /^Gamepad.*$/,
    counterpart: Counterpart.WEBVIEW,
    note: "Unverified in a webview"
  },
  {
    title: "MIDI",
    globals: /^MIDI.*$/,
    counterpart: Counterpart.NONE,
    note: "The device page refuses midi"
  }
];
