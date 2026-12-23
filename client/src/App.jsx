import { useEffect, useState, useCallback } from 'react';
import BanjirMap from './components/BanjirMap';
import './App.css';

export default function App() {
  const [ppsList, setPpsList] = useState([]);
  const [stations, setStations] = useState([]);
  const [selectedPpsId, setSelectedPpsId] = useState(null);
  const [itemFilter, setItemFilter] = useState('');
  const [districtFilter, setDistrictFilter] = useState('');
  const [mode, setMode] = useState('donor'); // 'donor' | 'officer' (secured by Cognito in Step 1.4)
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);

  // Cognito officer auth state
  const [authConfig, setAuthConfig] = useState({
    region: 'ap-southeast-2',
    userPoolId: '',
    clientId: ''
  });
  const [accessToken, setAccessToken] = useState(
    () => sessionStorage.getItem('banjirlink_officer_token') || ''
  );
  const [officerEmail, setOfficerEmail] = useState(
    () => sessionStorage.getItem('banjirlink_officer_email') || ''
  );
  const [loginForm, setLoginForm] = useState({ username: '', password: '' });
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Donor pledge form state
  const [pledgeTarget, setPledgeTarget] = useState(null);
  const [pledgeForm, setPledgeForm] = useState({
    donorName: '',
    donorOrg: 'Individual',
    quantity: '',
    note: ''
  });

  // Officer update forms state
  const [officerForm, setOfficerForm] = useState({ occupants: 0, capacity: 100, status: 'open' });
  const [newNeed, setNewNeed] = useState({
    item: '',
    category: 'Food & Water',
    neededQty: '',
    unit: 'packs',
    urgency: 'high'
  });

  useEffect(() => {
    fetch('/api/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((cfg) => {
        if (cfg) setAuthConfig(cfg);
      })
      .catch(() => {});
  }, []);

  const loadData = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (itemFilter.trim()) params.set('item', itemFilter.trim());
      if (districtFilter.trim()) params.set('district', districtFilter.trim());

      const [ppsRes, stRes] = await Promise.all([
        fetch(`/api/pps?${params.toString()}`),
        fetch('/api/stations')
      ]);

      const ppsJson = await ppsRes.json();
      const stJson = await stRes.json();
      const list = ppsJson.data || [];

      setPpsList(list);
      setStations(stJson.data || []);

      setSelectedPpsId((prev) => {
        if (prev && list.some((p) => p.ppsId === prev)) return prev;
        return list[0]?.ppsId || null;
      });
    } catch (err) {
      setMessage(`Error loading data: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }, [itemFilter, districtFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedPps = ppsList.find((p) => p.ppsId === selectedPpsId) || null;

  // Sync officer edit form when selected PPS changes
  useEffect(() => {
    if (selectedPps) {
      setOfficerForm({
        occupants: selectedPps.occupants,
        capacity: selectedPps.capacity,
        status: selectedPps.status
      });
    }
  }, [selectedPps]);

  function clearOfficerSession(notice = '') {
    sessionStorage.removeItem('banjirlink_officer_token');
    sessionStorage.removeItem('banjirlink_officer_email');
    setAccessToken('');
    setOfficerEmail('');
    if (notice) setMessage(notice);
  }

  async function handleOfficerLogin(e) {
    e.preventDefault();
    setAuthError('');
    setMessage('');

    if (!authConfig.clientId) {
      setAuthError('Cognito client ID is not configured on the server.');
      return;
    }

    setAuthBusy(true);
    try {
      const region = authConfig.region || 'ap-southeast-2';
      const endpoint = `https://cognito-idp.${region}.amazonaws.com/`;
      const username = loginForm.username.trim();

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-amz-json-1.1',
          'X-Amz-Target': 'AWSCognitoIdentityProviderService.InitiateAuth'
        },
        body: JSON.stringify({
          AuthFlow: 'USER_PASSWORD_AUTH',
          ClientId: authConfig.clientId,
          AuthParameters: {
            USERNAME: username,
            PASSWORD: loginForm.password
          }
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.message || data.Message || 'Sign-in failed.');
        return;
      }

      if (data.ChallengeName === 'NEW_PASSWORD_REQUIRED') {
        setAuthError(
          'Temporary password detected. Set a permanent password in Cognito first.'
        );
        return;
      }

      const token = data.AuthenticationResult?.AccessToken || '';
      if (!token) {
        setAuthError('Cognito did not return an access token.');
        return;
      }

      sessionStorage.setItem('banjirlink_officer_token', token);
      sessionStorage.setItem('banjirlink_officer_email', username);
      setAccessToken(token);
      setOfficerEmail(username);
      setLoginForm({ username: '', password: '' });
      setMessage(`Signed in as ${username}.`);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthBusy(false);
    }
  }

  function handleOfficerLogout() {
    clearOfficerSession('Signed out of Officer View.');
  }

  async function handlePledgeSubmit(e) {
    e.preventDefault();
    if (!pledgeTarget || !selectedPps) return;
    setMessage('');

    const res = await fetch('/api/pledges', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ppsId: selectedPps.ppsId,
        needId: pledgeTarget.needId,
        donorName: pledgeForm.donorName,
        donorOrg: pledgeForm.donorOrg,
        quantity: Number(pledgeForm.quantity),
        note: pledgeForm.note
      })
    });

    const data = await res.json();
    if (!res.ok) {
      setMessage(`Pledge failed: ${data.error}`);
      return;
    }

    setMessage(`Pledged ${data.quantity} ${pledgeTarget.unit} of ${pledgeTarget.item} to ${selectedPps.name}.`);
    setPledgeTarget(null);
    setPledgeForm({ donorName: '', donorOrg: 'Individual', quantity: '', note: '' });
    loadData();
  }

  async function handleOfficerUpdate(e) {
    e.preventDefault();
    if (!selectedPps) return;
    setMessage('');

    if (!accessToken) {
      setMessage('Please sign in as an officer before updating PPS status.');
      return;
    }

    const res = await fetch(`/api/pps/${selectedPps.ppsId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        occupants: Number(officerForm.occupants),
        capacity: Number(officerForm.capacity),
        status: officerForm.status
      })
    });

    const data = await res.json();
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        clearOfficerSession(`Update failed (${res.status}): ${data.error}`);
        return;
      }
      setMessage(`Update failed: ${data.error}`);
      return;
    }
    setMessage(`Updated ${data.name} (${data.occupants}/${data.capacity}, ${data.status.toUpperCase()}).`);
    loadData();
  }

  async function handleAddNeed(e) {
    e.preventDefault();
    if (!selectedPps) return;
    setMessage('');

    if (!accessToken) {
      setMessage('Please sign in as an officer before adding supply needs.');
      return;
    }

    const res = await fetch(`/api/pps/${selectedPps.ppsId}/needs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        ...newNeed,
        neededQty: Number(newNeed.neededQty)
      })
    });

    const data = await res.json();
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        clearOfficerSession(`Could not add need (${res.status}): ${data.error}`);
        return;
      }
      setMessage(`Could not add need: ${data.error}`);
      return;
    }
    setMessage(`Added need "${data.item}" (${data.neededQty} ${data.unit}) to ${selectedPps.name}.`);
    setNewNeed({ item: '', category: 'Food & Water', neededQty: '', unit: 'packs', urgency: 'high' });
    loadData();
  }

  async function handleSimulateRise(station) {
    const isAlreadyDanger = station.alertStatus === 'danger' || station.waterLevel >= station.dangerLevel;
    const res = await fetch(`/api/stations/${station.stationId}/simulate-rise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reset: isAlreadyDanger })
    });
    const data = await res.json();
    if (res.ok) {
      setMessage(
        data.alertStatus === 'danger'
          ? `ALERT DEMO: ${data.name} crossed danger level (${data.waterLevel} m >= ${data.dangerLevel} m)!`
          : `Reset ${data.name} back to normal (${data.waterLevel} m).`
      );
      loadData();
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <h1>BanjirLink</h1>
          <p className="subtitle">Real-time PPS Capacity, Supply Needs &amp; JPS River Levels</p>
        </div>
        <div className="mode-switch">
          <button
            className={mode === 'donor' ? 'active' : ''}
            onClick={() => setMode('donor')}
          >
            Donor / NGO View
          </button>
          <button
            className={mode === 'officer' ? 'active' : ''}
            onClick={() => setMode('officer')}
          >
            PPS Officer View
          </button>
        </div>
      </header>

      <section className="filter-bar">
        <input
          type="text"
          placeholder="Filter by needed item (e.g. diapers, water, medicine)..."
          value={itemFilter}
          onChange={(e) => setItemFilter(e.target.value)}
        />
        <input
          type="text"
          placeholder="Filter by district (e.g. Petaling, Kota Bharu)..."
          value={districtFilter}
          onChange={(e) => setDistrictFilter(e.target.value)}
        />
        <button onClick={() => { setItemFilter(''); setDistrictFilter(''); }}>Clear</button>
      </section>

      {message && <div className="banner">{message}</div>}

      <main className="main-grid">
        <div className="left-column">
          <BanjirMap
            ppsList={ppsList}
            stations={stations}
            selectedPpsId={selectedPpsId}
            onSelectPps={setSelectedPpsId}
          />

          <div className="card">
            <h3>JPS River Water Levels (Demo Trigger)</h3>
            {stations.length === 0 ? (
              <p className="muted">No river stations seeded yet.</p>
            ) : (
              <div className="station-list">
                {stations.map((st) => {
                  const isDanger = st.alertStatus === 'danger' || st.waterLevel >= st.dangerLevel;
                  return (
                    <div key={st.stationId} className={`station-row ${isDanger ? 'danger' : ''}`}>
                      <div>
                        <strong>{st.name}</strong>
                        <div className="muted">
                          {st.district}, {st.state} — <b>{st.waterLevel} m</b> (Danger: {st.dangerLevel} m)
                        </div>
                      </div>
                      <button
                        className={isDanger ? 'btn-secondary' : 'btn-danger'}
                        onClick={() => handleSimulateRise(st)}
                      >
                        {isDanger ? 'Reset Level' : 'Simulate Rise'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <aside className="right-column">
          {mode === 'officer' && !accessToken && (
            <div className="card">
              <h3>PPS Officer Sign-In</h3>
              <p className="muted">
                Sign in with a Cognito account in the <code>officers</code> group.
              </p>
              {authError && <div className="banner">{authError}</div>}
              <form className="subform" onSubmit={handleOfficerLogin}>
                <input
                  required
                  placeholder="Officer email or username"
                  value={loginForm.username}
                  onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                />
                <input
                  required
                  type="password"
                  placeholder="Password"
                  value={loginForm.password}
                  onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                />
                <button type="submit" className="btn-primary" disabled={authBusy}>
                  {authBusy ? 'Signing in...' : 'Sign In'}
                </button>
              </form>
            </div>
          )}

          {mode === 'officer' && accessToken && (
            <div className="card row-between">
              <span className="muted">
                Officer: <strong>{officerEmail || 'Authenticated'}</strong>
              </span>
              <button type="button" className="btn-secondary" onClick={handleOfficerLogout}>
                Sign Out
              </button>
            </div>
          )}

          <div className="card">
            <h3>Relief Centres ({ppsList.length})</h3>
            {loading ? (
              <p className="muted">Loading PPS centres...</p>
            ) : (
              <div className="pps-tabs">
                {ppsList.map((pps) => (
                  <button
                    key={pps.ppsId}
                    className={`pps-chip ${pps.ppsId === selectedPpsId ? 'selected' : ''}`}
                    onClick={() => { setSelectedPpsId(pps.ppsId); setPledgeTarget(null); }}
                  >
                    <span className={`badge badge-${pps.status}`}>{pps.status}</span>
                    <span>{pps.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {selectedPps && (
            <div className="card">
              <div className="pps-header">
                <div>
                  <h2>{selectedPps.name}</h2>
                  <p className="muted">{selectedPps.district}, {selectedPps.state}</p>
                </div>
                <span className={`badge badge-${selectedPps.status}`}>
                  {selectedPps.status.toUpperCase()}
                </span>
              </div>

              <div className="capacity-box">
                <div className="row-between">
                  <span>Occupants vs. Capacity</span>
                  <strong>{selectedPps.occupants} / {selectedPps.capacity}</strong>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${Math.min(100, Math.round((selectedPps.occupants / selectedPps.capacity) * 100))}%`,
                      background: selectedPps.status === 'full' ? '#dc2626' : '#2563eb'
                    }}
                  />
                </div>
              </div>

              <h3>Supply Needs (Needed vs. Already Pledged)</h3>
              {(selectedPps.needs || []).length === 0 ? (
                <p className="muted">No active needs listed.</p>
              ) : (
                <div className="needs-list">
                  {selectedPps.needs.map((n) => {
                    const remaining = Math.max(0, n.neededQty - (n.pledgedQty || 0));
                    const pct = Math.min(100, Math.round(((n.pledgedQty || 0) / n.neededQty) * 100));
                    return (
                      <div key={n.needId} className="need-item">
                        <div className="row-between">
                          <div>
                            <strong>{n.item}</strong>{' '}
                            <span className={`urgency urgency-${n.urgency}`}>{n.urgency}</span>
                          </div>
                          {mode === 'donor' && remaining > 0 && (
                            <button className="btn-primary" onClick={() => setPledgeTarget(n)}>
                              Pledge
                            </button>
                          )}
                        </div>
                        <div className="muted small">
                          Pledged: <b>{n.pledgedQty || 0}</b> / Needed: <b>{n.neededQty} {n.unit}</b>{' '}
                          ({remaining > 0 ? `${remaining} still needed` : 'Fulfilled'})
                        </div>
                        <div className="progress-track">
                          <div
                            className="progress-fill"
                            style={{ width: `${pct}%`, background: remaining === 0 ? '#16a34a' : '#f59e0b' }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {mode === 'donor' && pledgeTarget && (
                <form className="subform" onSubmit={handlePledgeSubmit}>
                  <h4>Pledge: {pledgeTarget.item}</h4>
                  <input
                    required
                    placeholder="Your name"
                    value={pledgeForm.donorName}
                    onChange={(e) => setPledgeForm({ ...pledgeForm, donorName: e.target.value })}
                  />
                  <input
                    placeholder="NGO / Organisation (or Individual)"
                    value={pledgeForm.donorOrg}
                    onChange={(e) => setPledgeForm({ ...pledgeForm, donorOrg: e.target.value })}
                  />
                  <input
                    required
                    type="number"
                    min="1"
                    placeholder={`Quantity (${pledgeTarget.unit})`}
                    value={pledgeForm.quantity}
                    onChange={(e) => setPledgeForm({ ...pledgeForm, quantity: e.target.value })}
                  />
                  <input
                    placeholder="Drop-off note (optional)"
                    value={pledgeForm.note}
                    onChange={(e) => setPledgeForm({ ...pledgeForm, note: e.target.value })}
                  />
                  <div className="form-actions">
                    <button type="submit" className="btn-primary">Confirm Pledge</button>
                    <button type="button" className="btn-secondary" onClick={() => setPledgeTarget(null)}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {mode === 'officer' && accessToken && (
                <>
                  <form className="subform" onSubmit={handleOfficerUpdate}>
                    <h4>Update PPS Capacity &amp; Status</h4>
                    <div className="form-grid-3">
                      <label>
                        Occupants
                        <input
                          type="number"
                          min="0"
                          value={officerForm.occupants}
                          onChange={(e) => setOfficerForm({ ...officerForm, occupants: e.target.value })}
                        />
                      </label>
                      <label>
                        Capacity
                        <input
                          type="number"
                          min="1"
                          value={officerForm.capacity}
                          onChange={(e) => setOfficerForm({ ...officerForm, capacity: e.target.value })}
                        />
                      </label>
                      <label>
                        Status
                        <select
                          value={officerForm.status}
                          onChange={(e) => setOfficerForm({ ...officerForm, status: e.target.value })}
                        >
                          <option value="open">Open</option>
                          <option value="full">Full</option>
                          <option value="closed">Closed</option>
                        </select>
                      </label>
                    </div>
                    <button type="submit" className="btn-primary">Save PPS Status</button>
                  </form>

                  <form className="subform" onSubmit={handleAddNeed}>
                    <h4>Add Supply Need</h4>
                    <input
                      required
                      placeholder="Item name (e.g. Sanitary pads)"
                      value={newNeed.item}
                      onChange={(e) => setNewNeed({ ...newNeed, item: e.target.value })}
                    />
                    <div className="form-grid-3">
                      <input
                        required
                        type="number"
                        min="1"
                        placeholder="Qty"
                        value={newNeed.neededQty}
                        onChange={(e) => setNewNeed({ ...newNeed, neededQty: e.target.value })}
                      />
                      <input
                        placeholder="Unit (packs)"
                        value={newNeed.unit}
                        onChange={(e) => setNewNeed({ ...newNeed, unit: e.target.value })}
                      />
                      <select
                        value={newNeed.urgency}
                        onChange={(e) => setNewNeed({ ...newNeed, urgency: e.target.value })}
                      >
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                      </select>
                    </div>
                    <button type="submit" className="btn-primary">Add Need</button>
                  </form>
                </>
              )}
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}