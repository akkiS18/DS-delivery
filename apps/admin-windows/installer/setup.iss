; DS Admin for Windows. Per user, no administrator rights. Built by scripts\build.ps1 -Setup
#define AppName "DS Admin"
#define Exe "DsAdmin.exe"
#define Files "..\src\DsAdmin.App\bin\publish"
#define AppVersion GetVersionNumbersString(Files + "\" + Exe)

[Setup]
AppId={{3C6E1E0B-5B0E-4E7B-9E0C-6E0B5D6C2A41}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=DS Delivery
DefaultDirName={localappdata}\{#AppName}
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
OutputBaseFilename=DsAdminSetup
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
SetupIconFile=..\src\DsAdmin.App\Resources\app.ico
UninstallDisplayIcon={app}\{#Exe}
CloseApplications=force

[Languages]
Name: "uzbek"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Ish stolida belgi"; GroupDescription: "Qoʻshimcha:"
Name: "autostart"; Description: "Windows bilan birga yoqilsin"; GroupDescription: "Qoʻshimcha:"

[InstallDelete]
; The screens carry a new file name in every version.
Type: filesandordirs; Name: "{app}\web"

[Files]
Source: "{#Files}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#Exe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#Exe}"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "DsAdmin"; ValueData: """{app}\{#Exe}"" --minimized"; Flags: uninsdeletevalue; Tasks: autostart

[Run]
Filename: "{app}\{#Exe}"; Description: "DS Admin ni ochish"; Flags: nowait postinstall skipifsilent
Filename: "{app}\{#Exe}"; Flags: nowait; Check: WizardSilent
