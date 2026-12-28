; 墨读 Markdown —— NSIS 自定义脚本
; 卸载时询问是否一并删除配置目录（设置、最近打开记录）

!macro customUnInstall
  MessageBox MB_YESNO|MB_ICONQUESTION "是否同时删除「墨读 Markdown」的配置与最近打开记录？$\r$\n（删除后重装将恢复默认设置）" IDNO moduKeepData
    RMDir /r "$APPDATA\墨读 Markdown"
  moduKeepData:
!macroend