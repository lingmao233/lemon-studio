Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"

Name "Weave Studio"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\Weave Studio"
InstallDirRegKey HKCU "Software\Weave Studio" "InstallDir"
RequestExecutionLevel user
SetCompressor /FINAL zlib
ShowInstDetails show
ShowUninstDetails show
Icon "${ICON}"
UninstallIcon "${ICON}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=2052 "ProductName" "Weave Studio"
VIAddVersionKey /LANG=2052 "FileDescription" "Weave Studio 简体中文安装程序"
VIAddVersionKey /LANG=2052 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=2052 "LegalCopyright" "Weave Studio contributors"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\WeaveStudio.exe"
!define MUI_FINISHPAGE_RUN_TEXT "启动 Weave Studio 协作画布"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
BrandingText "Weave Studio"

!define UNINSTALL_REG "Software\Microsoft\Windows\CurrentVersion\Uninstall\WeaveStudio"
Function .onInit
    ${IfNot} ${RunningX64}
        MessageBox MB_ICONSTOP "此安装包需要 64 位 Windows。"
        Abort
    ${EndIf}
    SetRegView 64
FunctionEnd

; An explicit /D from a silent install is subject to the same checks as the directory page.
Function CheckDestination
    ReadRegStr $3 HKCU "Software\Weave Studio" "InstallDir"
    ${If} $INSTDIR == $3
    ${AndIf} ${FileExists} "$INSTDIR\WeaveStudio.exe"
    ${AndIf} ${FileExists} "$INSTDIR\uninstall.exe"
        Return
    ${EndIf}
    ClearErrors
    FindFirst $1 $2 "$INSTDIR\*"
    ${DoUntil} ${Errors}
        ${If} $2 != "."
        ${AndIf} $2 != ".."
            FindClose $1
            MessageBox MB_ICONSTOP "所选目录已有文件。请返回并选择一个新的空目录。" /SD IDOK
            SetErrorLevel 2
            Abort
        ${EndIf}
        FindNext $1 $2
    ${Loop}
    FindClose $1
FunctionEnd

Section "Weave Studio"
    SetShellVarContext current
    Call CheckDestination
    ReadRegStr $0 HKCU "Software\Weave Studio" "InstallDir"
    ${If} $0 != ""
    ${AndIf} ${FileExists} "$0\uninstall.exe"
        ExecWait '"$0\uninstall.exe" /S _?=$0' $1
        ${If} $1 != 0
            MessageBox MB_ICONSTOP "请退出正在运行的 Weave Studio，再重新安装。" /SD IDOK
            Abort
        ${EndIf}
        Delete "$0\uninstall.exe"
        RMDir "$0"
    ${EndIf}
    SetOutPath "$INSTDIR"
    File /r "${PAYLOAD}\*.*"
    WriteUninstaller "$INSTDIR\uninstall.exe"
    CreateDirectory "$SMPROGRAMS\Weave Studio"
    CreateShortCut "$SMPROGRAMS\Weave Studio\Weave Studio.lnk" "$INSTDIR\WeaveStudio.exe"
    CreateShortCut "$SMPROGRAMS\Weave Studio\卸载 Weave Studio.lnk" "$INSTDIR\uninstall.exe"
    CreateShortCut "$DESKTOP\Weave Studio.lnk" "$INSTDIR\WeaveStudio.exe"
    WriteRegStr HKCU "Software\Weave Studio" "InstallDir" "$INSTDIR"
    WriteRegStr HKCU "${UNINSTALL_REG}" "DisplayName" "Weave Studio"
    WriteRegStr HKCU "${UNINSTALL_REG}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${UNINSTALL_REG}" "Publisher" "Weave Studio"
    WriteRegStr HKCU "${UNINSTALL_REG}" "DisplayIcon" "$INSTDIR\WeaveStudio.exe"
    WriteRegStr HKCU "${UNINSTALL_REG}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${UNINSTALL_REG}" "UninstallString" '"$INSTDIR\uninstall.exe"'
    WriteRegStr HKCU "${UNINSTALL_REG}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
    WriteRegDWORD HKCU "${UNINSTALL_REG}" "NoModify" 1
    WriteRegDWORD HKCU "${UNINSTALL_REG}" "NoRepair" 1
SectionEnd

Section "Uninstall"
    SetRegView 64
    SetShellVarContext current
    ${If} ${FileExists} "$INSTDIR\WeaveStudio.exe"
        ClearErrors
        ExecWait '"$INSTDIR\WeaveStudio.exe" --quit' $0
        ${If} ${Errors}
        ${OrIf} $0 != 0
            MessageBox MB_ICONSTOP "请先从通知区域退出 Weave Studio，再卸载。" /SD IDOK
            SetErrorLevel 1
            Abort
        ${EndIf}
        ; The tray releases its mutex just before the CLR unmaps its executable.
        ; Finish deleting the exact image before removing application files or registration.
        StrCpy $1 0
        ${Do}
            Delete "$INSTDIR\WeaveStudio.exe"
            ${IfNot} ${FileExists} "$INSTDIR\WeaveStudio.exe"
                ClearErrors
                ${ExitDo}
            ${EndIf}
            IntOp $1 $1 + 1
            ${If} $1 >= 50
                MessageBox MB_ICONSTOP "Weave Studio 程序文件仍被占用。请稍后重新运行卸载程序。" /SD IDOK
                SetErrorLevel 1
                Abort
            ${EndIf}
            Sleep 100
        ${Loop}
    ${EndIf}
    Delete "$DESKTOP\Weave Studio.lnk"
    Delete "$SMPROGRAMS\Weave Studio\Weave Studio.lnk"
    Delete "$SMPROGRAMS\Weave Studio\卸载 Weave Studio.lnk"
    RMDir "$SMPROGRAMS\Weave Studio"
    ; The manifest removes only installed files, including on upgrade.
    !include "${UNINSTALL_LIST}"
    Delete "$INSTDIR\uninstall.exe"
    RMDir "$INSTDIR"
    DeleteRegKey HKCU "${UNINSTALL_REG}"
    DeleteRegKey HKCU "Software\Weave Studio"
SectionEnd
