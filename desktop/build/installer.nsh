; Désinstallation : retire aussi le lancement avec Windows (sauf pendant une mise à jour).
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "app.sharedblacklist.desktop"
  ${endIf}
!macroend
