; GuroHub AIO installer hooks.
;
; Until December 2026 the app was installed as "GuroHub Video Downloader".
; Windows keys an install by that name, so the renamed app would sit next to
; the old one. Before installing, quietly remove the old copy. Its settings
; and saved work are kept: they live under the app ID
; (com.gurohub.videodownloader), which did not change, and a silent uninstall
; never deletes app data.

!define OLD_PRODUCT "GuroHub Video Downloader"
!define OLD_UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${OLD_PRODUCT}"

!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $R0 HKCU "${OLD_UNINSTKEY}" "UninstallString"
  ${If} $R0 != ""
    ReadRegStr $R1 HKCU "${OLD_UNINSTKEY}" "InstallLocation"
    ; Both values are stored in quotes.
    StrCpy $R2 $R1 1
    ${If} $R2 == '"'
      StrCpy $R1 $R1 -1 1
    ${EndIf}
    DetailPrint "Removing the old GuroHub Video Downloader..."
    ; _?= keeps the uninstaller in place so ExecWait really waits for it.
    ExecWait '$R0 /S _?=$R1'
    Delete "$R1\uninstall.exe"
    RMDir "$R1"
    DeleteRegKey HKCU "${OLD_UNINSTKEY}"
    ; The old start-with-Windows entry pointed at the removed program; the
    ; app writes a new one under its new name on the next start if it is on.
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${OLD_PRODUCT}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${OLD_PRODUCT}"
  ${EndIf}
!macroend
