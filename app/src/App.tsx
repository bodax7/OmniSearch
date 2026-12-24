import { AppProvider, useApp } from './context'
import { Favorites, History, Home, Pending, Research, Saved } from './pages/pages'
import { Results } from './pages/results'
import { Sources } from './pages/sources'
import { Settings } from './pages/settings'

function Router() {
  const { route } = useApp()
  switch (route.name) {
    case 'results': return <Results />
    case 'saved': return <Saved />
    case 'history': return <History />
    case 'favorites': return <Favorites />
    case 'research': return <Research />
    case 'sources': return <Sources />
    case 'alerts': return <Pending which="alerts" />
    case 'settings': return <Settings />
    default: return <Home />
  }
}
export default function App() { return <AppProvider><Router /></AppProvider> }
