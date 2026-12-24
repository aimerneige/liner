; electron-builder includes this file by its name.
;
; On a computer it is not for, the ARM installer would report success and
; install nothing. Before Windows 11, ARM computers cannot run x64 programs,
; and Navidrome and ffmpeg are such (see scripts/vendor.mjs).
!macro customInit
  !ifdef APP_ARM64
    ${IfNot} ${IsNativeARM64}
    ${OrIfNot} ${AtLeastBuild} 22000
      MessageBox MB_OK|MB_ICONEXCLAMATION "This installer is for Windows 11 on ARM. For other computers, download the one named Windows-x64.$\n$\n此安装包只适用于 ARM 芯片的 Windows 11。其他电脑请下载名称中带 Windows-x64 的安装包。" /SD IDOK
      SetErrorLevel 2
      Quit
    ${EndIf}
  !endif
!macroend
