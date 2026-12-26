import { useEffect, useState } from "react"
import SignIn from "./components/SignIn"
import { ApiError, api , type User } from "./lib/api"
import Dashboard from "./components/Dashboard"
import Waveform from "./components/Waveform"

type Auth = {kind:'loading'} 
          | {kind : 'signed-out'} 
          | {kind: 'signed-in' ; user: User}

function takeExpiredFlag(): boolean {
  const params = new URLSearchParams(window.location.search)
  const expired = params.get('signin') === 'expired'
  if(expired){
    window.history.replaceState(null, '', window.location.pathname)
  }
  return expired
}

export default function App(){
  const [auth, setAuth] = useState<Auth>(
    {kind:'loading'}
  )
  const [linkExpired] = useState(takeExpiredFlag)
  const [signOutFailed, setSignOutFailed] = useState(false)

  useEffect(() => {
    api
      .me()
      .then((user) => setAuth({kind: 'signed-in', user}))
      .catch((error) => {
        if(!(error instanceof ApiError && error.status === 401)) {
          console.error('Checking the session failed: ', error)
        }
        setAuth({kind: 'signed-out'})
      })
    }, [])
    
    async function signOut(){
      setSignOutFailed(false)
      try {
        await api.logout()
        window.history.replaceState(null, '', '/')
        setAuth({kind:'signed-out'})
      } catch (error) {
        console.error('Signing out failed: ', error)
        setSignOutFailed(true)
      }
    }

    return (
      <>
        <header className="top">
          <a className="brand" href="/">
            <img src="/favicon.svg" alt="" width="32" height="32" />
            ClearWave
          </a>
          {auth.kind === 'signed-in' && (
            <div className="account">
              <span className="email">{auth.user.email}</span>
              <button type="button" className="link" onClick={signOut}>
                Sign out
              </button>
            </div>
          )}
        </header>

        <main>
          {signOutFailed && <p className="error" role="alert">Could not sign out. Check your connection and try again.</p>}
          {auth.kind === 'loading' && <p className="hint">Loading...</p>}
          {auth.kind === 'signed-out' && <Landing linkExpired={linkExpired}/>}
          {auth.kind === 'signed-in' && <Dashboard/>}
        </main>
      </>
    )
}

function Landing({ linkExpired }: { linkExpired: boolean }) {
  return (
    <>
      <div className="hero">
        <div>
          <h1>Find your sample in released songs. Get paid for it.</h1>
          <p className="lede">
            Upload a loop or recording you made. ClearWave finds released songs that use it and helps you ask for your share.
          </p>
        </div>
        <SignIn linkExpired={linkExpired}/>
      </div>

      <figure className="hero-wave">
        <figcaption>Your sample, inside their song</figcaption>
        <Waveform mode="found"/>
      </figure>

      <ol className="steps">
        <li>
          <h2>Upload</h2>
          <p>Add the original audio, up to 20 MB.</p>
        </li>
        <li>
          <h2>Match</h2>
          <p>See which songs contain it, who released them and where it plays.</p>
        </li>
        <li>
          <h2>Estimate</h2>
          <p>Enter the stream count and your share to get a rough figure.</p>
        </li>
        <li>
          <h2>Propose</h2>
          <p>Email the rights holder your fee with your own payment link.</p>
        </li>
      </ol>
    </>
  )
}
