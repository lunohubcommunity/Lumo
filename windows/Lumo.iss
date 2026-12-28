[Setup]
AppId=LumoClient.Windows.x64
AppName=Lumo
AppVersion=1.5.3
AppVerName=Lumo 1.5.3
AppPublisher=Lumo
VersionInfoVersion=1.5.3.0
VersionInfoDescription=Установка Lumo
VersionInfoCompany=Lumo
DefaultDirName={localappdata}\Programs\Lumo
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
DisableProgramGroupPage=yes
DisableDirPage=no
DisableWelcomePage=no
DisableReadyPage=yes
UninstallDisplayIcon={app}\Lumo.exe
SetupIconFile=lumo.ico
WizardStyle=modern dark
WizardBackColor=#0b110e
WizardImageBackColor=#0b110e
WizardImageFile=wizard.bmp
WizardSmallImageFile=small.bmp
WizardImageStretch=yes
Compression=lzma2/max
SolidCompression=yes
OutputDir={#TargetDir}
OutputBaseFilename=Lumo-Setup-x64
AppMutex=Local\LumoClient-1
CloseApplications=no
RestartApplications=no
CreateUninstallRegKey=not PortableMode

[Languages]
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"

[Messages]
WelcomeLabel1=Установка Lumo
WelcomeLabel2=Мастер установит Lumo 1.5.3 для вашей учётной записи Windows.%n%nДля работы приложения нужны .NET Framework 4.8 и Microsoft Edge WebView2. Для подключения понадобится ключ сервера или ссылка на подписку.%n%nНажмите «Далее», чтобы выбрать папку установки.
FinishedHeadingLabel=Lumo установлен
FinishedLabel=Откройте Lumo и добавьте ключ сервера или ссылку на подписку. Если у вас уже есть сохранённые профили, они останутся в приложении.

[Tasks]
Name: "desktopicon"; Description: "Создать ярлык на рабочем столе"; GroupDescription: "Ярлыки"; Flags: checkedonce; Check: not PortableMode

[Files]
Source: "{#Payload}\*.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Payload}\*.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Payload}\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Payload}\ui\*"; DestDir: "{app}\ui"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Payload}\licenses\*"; DestDir: "{app}\licenses"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\Lumo"; Filename: "{app}\Lumo.exe"; WorkingDir: "{app}"; Check: not PortableMode
Name: "{userdesktop}\Lumo"; Filename: "{app}\Lumo.exe"; WorkingDir: "{app}"; Tasks: desktopicon; Check: not PortableMode

[Run]
Filename: "{app}\Lumo.exe"; WorkingDir: "{app}"; Flags: nowait runasoriginaluser; Check: AppUpdate
Filename: "{app}\Lumo.exe"; WorkingDir: "{app}"; Description: "Запустить Lumo"; Flags: nowait postinstall skipifsilent

[Code]
function AppUpdate: Boolean;
begin
  Result := WizardSilent and (ExpandConstant('{param:LUMOUPDATE|0}') = '1');
end;

function PortableMode: Boolean;
begin
  Result := ExpandConstant('{param:PORTABLE|0}') = '1';
end;

