import { useState } from 'react'
import UploadData from './UploadData.jsx'
import Users from './Users.jsx'
import Rules from './Rules.jsx'

export default function Admin({ me, signOut }) {
  const [tab, setTab] = useState('data')
  return (
    <div className="page">
      <header className="top">
        <div>
          <div className="brand">CLP Admin</div>
          <div className="muted small">Signed in as {me.name}</div>
        </div>
        <div className="actions">
          <a href="#">Back to dashboard</a>
          <button className="link" onClick={signOut}>Sign out</button>
        </div>
      </header>
      <nav className="tabs">
        {[['data', 'Monthly data'], ['users', 'Users & PINs'], ['rules', 'Incentive rules']].map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </nav>
      {tab === 'data' && <UploadData />}
      {tab === 'users' && <Users me={me} />}
      {tab === 'rules' && <Rules />}
    </div>
  )
}
