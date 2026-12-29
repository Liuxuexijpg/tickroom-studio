; Keep the existing per-user installation and avoid a second admin-mode prompt.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customWelcomePage
  !define MUI_DIRECTORYPAGE_TEXT_TOP "$(TickroomDirectory)"
  !define MUI_DIRECTORYPAGE_TEXT_DESTINATION "$(TickroomDestination)"
!macroend

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    LangString TickroomDirectory ${LANG_ENGLISH} "Choose an empty program folder or keep your current installation. Your local workspace and settings stay in your Windows user profile through updates and uninstalls."
    LangString TickroomDirectory ${LANG_SIMPCHINESE} "请选择空文件夹安装程序，或沿用原安装位置。工作区与设置单独保存在当前 Windows 用户目录中，升级和卸载时会保留。"
    LangString TickroomDestination ${LANG_ENGLISH} "Program folder"
    LangString TickroomDestination ${LANG_SIMPCHINESE} "程序安装目录"
    LangString TickroomInvalid ${LANG_ENGLISH} "Choose an empty folder outside the workspace, or keep your existing installation folder."
    LangString TickroomInvalid ${LANG_SIMPCHINESE} "请保留原安装位置，或选择工作区以外的空文件夹。"
  !endif
!macroend

; NSIS removes the installation tree during upgrades. Never put the application
; in an existing data folder. Only an existing registered install can be reused.
!macro customPageAfterChangeDir
  !undef MUI_PAGE_CUSTOMFUNCTION_PRE
  !define MUI_PAGE_CUSTOMFUNCTION_PRE TickroomInstallPre

  Function TickroomCheckDirectory
    StrCpy $1 "0"
    StrCmp $INSTDIR "" done
    ; GetFullPathName (the NSIS instruction) fails for missing parent folders.
    System::Call 'kernel32::GetFullPathNameW(w "$INSTDIR", i ${NSIS_MAX_STRLEN}, w .r0, p 0) i.r2'
    IntCmp $2 0 done done
    IntCmp $2 ${NSIS_MAX_STRLEN} done 0 done
    System::Call 'shlwapi::PathIsPrefixW(w "$APPDATA\Tickroom Studio", w r0) i.r2'
    StrCmp $2 0 +2
    Return
    System::Call 'shlwapi::PathIsPrefixW(w "$APPDATA\Tickroom Studio Dev", w r0) i.r2'
    StrCmp $2 0 +2
    Return
    StrCmp $0 "$perUserInstallationFolder" valid
    System::Call 'shlwapi::PathFileExistsW(w r0) i.r2'
    StrCmp $2 0 valid
    System::Call 'shlwapi::PathIsDirectoryEmptyW(w r0) i.r2'
    StrCmp $2 0 done
    valid:
    StrCpy $1 "1"
    done:
  FunctionEnd

  Function .onVerifyInstDir
    Call TickroomCheckDirectory
    StrCmp $1 "1" +2
    Abort
  FunctionEnd

  Function TickroomInstallPre
    ; Preserve both legacy "tickroom-studio" and manually typed folder names.
    ; The stock hook otherwise adds a second product folder inside either one.
    System::Call 'shlwapi::PathIsRootW(w "$INSTDIR") i.r0'
    StrCmp $0 0 +2
    Call instFilesPre
    Call TickroomCheckDirectory
    ${If} $1 != "1"
      MessageBox MB_OK|MB_ICONSTOP "$(TickroomInvalid)" /SD IDOK
      SetErrorLevel 2
      Quit
    ${EndIf}
  FunctionEnd
!macroend

!macro customInit
  ; Silent installers do not run page callbacks.
  ${If} ${Silent}
    Call TickroomInstallPre
  ${EndIf}
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "io.github.liuxuexijpg.tickroom"
  ${endif}
!macroend
