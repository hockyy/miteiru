// Must stay first: under Tauri it defines window.backend before any page code runs.
import '../platform/installTauriBridge'
import React, { useEffect } from 'react'
import type { AppProps } from 'next/app'
import { UserNotesProvider } from '../hooks/useUserNotes'
import { useAppFont } from '../hooks/useAppFont'
import { UpdateNotice } from '../components/UI/UpdateNotice'
import { CaptionShareStatusBar } from '../components/Subtitle/CaptionSharing'
import {disableDefaultContextMenu} from '../utils/contextMenu'
import {AppErrorBoundary} from '../components/UI/AppErrorBoundary'
import {useAssistantWindow} from '../hooks/useAssistantWindow'

// Bundled fonts (renderer/utils/fonts.ts): every weight, loaded per character range as needed.
import '@fontsource-variable/nunito/wght.css'
import '@fontsource-variable/noto-sans-jp/wght.css'
import '@fontsource-variable/noto-sans-sc/wght.css'
import '@fontsource-variable/noto-sans-tc/wght.css'
import '../styles/globals.css'
import '../styles/floating-captions.css'
import '../styles/floating-caption-text.css'

function AppContents({ Component, pageProps, router }: AppProps) {
  const [appFont] = useAppFont()
  useEffect(() => {
    // Local capture may follow a learner between Study and Video, never onto a page with no Stop control.
    if (router.pathname !== '/learn' && router.pathname !== '/video' && window.miteiru?.platform === 'win32') {
      void window.miteiru.liveCaptions.leave()
    }
  }, [router.pathname])
  useEffect(() => disableDefaultContextMenu(document), [])
  useAssistantWindow()
  useEffect(() => {
    document.documentElement.style.setProperty('--miteiru-app-font', appFont)
  }, [appFont])

  return (
    <UserNotesProvider>
      <Component {...pageProps} />
      <UpdateNotice />
      <CaptionShareStatusBar raised={router.pathname === '/video'} />
    </UserNotesProvider>
  )
}

function MyApp(props: AppProps) {
  if (props.router.pathname === '/captions') {
    const { Component, pageProps } = props
    return <AppErrorBoundary><Component {...pageProps} /></AppErrorBoundary>
  }
  return <AppErrorBoundary><AppContents {...props} /></AppErrorBoundary>
}

export default MyApp
