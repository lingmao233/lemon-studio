Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"

Name "Lemon Studio"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\Lemon Studio"
InstallDirRegKey HKCU "Software\Weave Studio" "InstallDir"
RequestExecutionLevel user
AllowSkipFiles off
SetCompressor /FINAL zlib
ShowInstDetails show
ShowUninstDetails show
Icon "${ICON}"
UninstallIcon "${ICON}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=2052 "ProductName" "Lemon Studio"
VIAddVersionKey /LANG=2052 "FileDescription" "Lemon Studio 简体中文安装程序"
VIAddVersionKey /LANG=2052 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=2052 "LegalCopyright" "Lemon Studio contributors"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\WeaveStudio.exe"
!define MUI_FINISHPAGE_RUN_TEXT "启动 Lemon Studio 协作画布"
!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE CheckDestination
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
BrandingText "Lemon Studio"

!define UNINSTALL_REG "Software\Microsoft\Windows\CurrentVersion\Uninstall\WeaveStudio"
Function .onInit
    ${IfNot} ${RunningX64}
        MessageBox MB_ICONSTOP "此安装包需要 64 位 Windows。"
        Abort
    ${EndIf}
    SetRegView 64
FunctionEnd

; Input $4 is a unique probe path. Output $4 is 1 if a real write succeeded.
Function ProbeFile
    ; CREATE_NEW and zero sharing protect pre-existing files. DELETE_ON_CLOSE
    ; also cleans up if the installer exits during this check.
    System::Call 'kernel32::CreateFileW(w r4, i 0x40010000, i 0, p 0, i 1, i 0x04000100, p 0) p.r2'
    StrCpy $4 0
    StrCmp $2 -1 done
    ClearErrors
    FileWrite $2 "W"
    FileClose $2
    IfErrors done
    StrCpy $4 1
done:
FunctionEnd

; Opening the existing file without truncating it tests the old uninstaller's
; ability to remove it, including clearing read-only only if necessary.
Function CheckLicense
    System::Call 'kernel32::GetFileAttributesW(w r5) i.r1 ?e'
    Pop $2
    ${If} $1 == -1
        StrCmp $2 2 done ; ERROR_FILE_NOT_FOUND
        StrCmp $2 3 done blocked ; ERROR_PATH_NOT_FOUND on an older release
    ${EndIf}
    IntOp $2 $1 & 0x410 ; directory or reparse point
    StrCmp $2 0 0 blocked
    StrCpy $2 0x10000 ; DELETE
    IntOp $1 $1 & 1
    ${If} $1 != 0
        IntOp $2 $2 | 0x100 ; FILE_WRITE_ATTRIBUTES
    ${EndIf}
    System::Call 'kernel32::CreateFileW(w r5, i r2, i 0, p 0, i 3, i 0, p 0) p.r1'
    StrCmp $1 -1 blocked
    System::Call 'kernel32::CloseHandle(p r1)'
done:
    Return
blocked:
    MessageBox MB_ICONSTOP "无法替换旧安装中的文件：$\r$\n$5$\r$\n请关闭占用此文件的程序，并确认当前账户有权修改旧安装目录，然后重试。" /SD IDOK
    SetErrorLevel 2
    Abort
FunctionEnd

!macro CheckPackageLicense relativePath
    StrCpy $5 "$3\${relativePath}"
    Call CheckLicense
!macroend

; Called both on leaving the directory page and before a silent or interactive upgrade.
Function CheckDestination
    ClearErrors
    CreateDirectory "$INSTDIR"
    IfErrors unwritable
    ; FILE_LIST_DIRECTORY and FILE_ADD_SUBDIRECTORY are independent of creating files.
    System::Call 'kernel32::CreateFileW(w "$INSTDIR", i 5, i 7, p 0, i 3, i 0x02000000, p 0) p.r1'
    StrCmp $1 -1 unwritable
    System::Call 'kernel32::CloseHandle(p r1)'

    ReadRegStr $3 HKCU "Software\Weave Studio" "InstallDir"
    ${If} $INSTDIR == $3
    ${AndIf} ${FileExists} "$INSTDIR\WeaveStudio.exe"
    ${AndIf} ${FileExists} "$INSTDIR\uninstall.exe"
        Goto probe
    ${EndIf}
    ClearErrors
    FindFirst $1 $2 "$INSTDIR\*"
    ${DoUntil} ${Errors}
        ${If} $2 != "."
        ${AndIf} $2 != ".."
            FindClose $1
            MessageBox MB_ICONSTOP "所选目录已有文件：$\r$\n$INSTDIR$\r$\n请选择一个新的空目录。" /SD IDOK
            SetErrorLevel 2
            Abort
        ${EndIf}
        FindNext $1 $2
    ${Loop}
    FindClose $1

probe:
    System::Call 'ole32::CoCreateGuid(g .r1) i.r2'
    StrCmp $2 0 0 unwritable
    StrCpy $4 "$INSTDIR\.weave-$1.tmp"
    Call ProbeFile
    StrCmp $4 0 unwritable
    ; Test inherited ACLs only when the parent grants FILE_DELETE_CHILD, so even
    ; a child with a restrictive ACL can be removed. Modify-only folders can also
    ; allow deletion through each child's own ACL.
    System::Call 'kernel32::CreateFileW(w "$INSTDIR", i 0x40, i 7, p 0, i 3, i 0x02000000, p 0) p.r2'
    StrCmp $2 -1 licenses
    System::Call 'kernel32::CloseHandle(p r2)'
    StrCpy $5 "$INSTDIR\.weave-$1.dir"
    System::Call 'kernel32::CreateDirectoryW(w r5, p 0) i.r2'
    StrCmp $2 0 unwritable
    StrCpy $4 "$5\write.tmp"
    Call ProbeFile
    System::Call 'kernel32::RemoveDirectoryW(w r5) i.r2'
    StrCmp $4 0 unwritable
    StrCmp $2 0 unwritable

licenses:
    ; The previous uninstaller runs even when moving to another directory. Check its
    ; package-owned licenses before it can close the app or remove any application files.
    ${If} $3 != ""
    ${AndIf} ${FileExists} "$3\WeaveStudio.exe"
    ${AndIf} ${FileExists} "$3\uninstall.exe"
        !insertmacro CheckPackageLicense "LICENSE.txt"
        !insertmacro CheckPackageLicense "git\LICENSE.txt"
        !insertmacro CheckPackageLicense "git\usr\share\licenses\libopenssl\LICENSE.txt"
        !insertmacro CheckPackageLicense "runtime\node_modules\npm\node_modules\signal-exit\LICENSE.txt"
        !insertmacro CheckPackageLicense "server\node_modules\koffi\LICENSE.txt"
    ${EndIf}
    SetErrorLevel 0
    Return
unwritable:
    MessageBox MB_ICONSTOP "当前账户无法在此目录写入安装文件或创建、移除子目录：$\r$\n$INSTDIR$\r$\n请选择有写入权限的空目录，例如：$\r$\n$LOCALAPPDATA\Programs\Lemon Studio" /SD IDOK
    SetErrorLevel 2
    Abort
FunctionEnd

Section "Lemon Studio"
    SetShellVarContext current
    Call CheckDestination
    ReadRegStr $0 HKCU "Software\Weave Studio" "InstallDir"
    ${If} $0 != ""
    ${AndIf} ${FileExists} "$0\WeaveStudio.exe"
    ${AndIf} ${FileExists} "$0\uninstall.exe"
        ClearErrors
        ExecWait '"$0\uninstall.exe" /S _?=$0' $1
        ${If} ${Errors}
        ${OrIf} $1 != 0
            MessageBox MB_ICONSTOP "请退出正在运行的 Lemon Studio，再重新安装。" /SD IDOK
            SetErrorLevel 1
            Abort
        ${EndIf}
        Delete "$0\uninstall.exe"
        RMDir "$0"
    ${EndIf}
    ; NSIS may abort inside a native extraction instruction before reaching IfErrors.
    SetErrorLevel 3
    ClearErrors
    SetOutPath "$INSTDIR"
    IfErrors extractionFailed
    SetOverwrite try
    File /r "${PAYLOAD}\*.*"
    IfErrors extractionFailed
    WriteUninstaller "$INSTDIR\uninstall.exe"
    IfErrors extractionFailed
    CreateDirectory "$SMPROGRAMS\Lemon Studio"
    CreateShortCut "$SMPROGRAMS\Lemon Studio\Lemon Studio.lnk" "$INSTDIR\WeaveStudio.exe"
    CreateShortCut "$SMPROGRAMS\Lemon Studio\卸载 Lemon Studio.lnk" "$INSTDIR\uninstall.exe"
    CreateShortCut "$DESKTOP\Lemon Studio.lnk" "$INSTDIR\WeaveStudio.exe"
    WriteRegStr HKCU "Software\Weave Studio" "InstallDir" "$INSTDIR"
    WriteRegStr HKCU "${UNINSTALL_REG}" "DisplayName" "Lemon Studio"
    WriteRegStr HKCU "${UNINSTALL_REG}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${UNINSTALL_REG}" "Publisher" "Lemon Studio"
    WriteRegStr HKCU "${UNINSTALL_REG}" "DisplayIcon" "$INSTDIR\WeaveStudio.exe"
    WriteRegStr HKCU "${UNINSTALL_REG}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${UNINSTALL_REG}" "UninstallString" '"$INSTDIR\uninstall.exe"'
    WriteRegStr HKCU "${UNINSTALL_REG}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
    WriteRegDWORD HKCU "${UNINSTALL_REG}" "NoModify" 1
    WriteRegDWORD HKCU "${UNINSTALL_REG}" "NoRepair" 1
    SetErrorLevel 0
    Goto complete
extractionFailed:
    MessageBox MB_ICONSTOP "未能完整写入安装文件：$\r$\n$INSTDIR$\r$\n请检查可用空间和写入权限，然后重新运行安装程序并选择一个新的空目录。" /SD IDOK
    SetErrorLevel 3
    Abort
complete:
SectionEnd

Section "Uninstall"
    SetRegView 64
    SetShellVarContext current
    ${If} ${FileExists} "$INSTDIR\WeaveStudio.exe"
        ClearErrors
        ExecWait '"$INSTDIR\WeaveStudio.exe" --quit' $0
        ${If} ${Errors}
        ${OrIf} $0 != 0
            MessageBox MB_ICONSTOP "请先从通知区域退出 Lemon Studio，再卸载。" /SD IDOK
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
                MessageBox MB_ICONSTOP "Lemon Studio 程序文件仍被占用。请稍后重新运行卸载程序。" /SD IDOK
                SetErrorLevel 1
                Abort
            ${EndIf}
            Sleep 100
        ${Loop}
    ${EndIf}
    Delete "$DESKTOP\Lemon Studio.lnk"
    Delete "$SMPROGRAMS\Lemon Studio\Lemon Studio.lnk"
    Delete "$SMPROGRAMS\Lemon Studio\卸载 Lemon Studio.lnk"
    RMDir "$SMPROGRAMS\Lemon Studio"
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
