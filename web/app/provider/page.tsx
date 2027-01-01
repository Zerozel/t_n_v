'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
type Profile = { display_name: string; status: string } | null;
export default function Provider() {
  const [profile, setProfile] = useState<Profile>(null);
  const [cats, setCats] = useState<{ id: string; name: string }[]>([]);
  const [note, setNote] = useState('');
  const load = useCallback(() => api('mine/provider').then(r => setProfile(r.profile)).catch(e => setNote(e.message)), []);
  useEffect(() => { load(); api('categories').then(setCats).catch(() => {}); }, [load]);
  const run = (path: string, done: string) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    try { await api(path, Object.fromEntries(new FormData(e.currentTarget)), 'POST'); setNote(done); load(); } catch (err) { setNote((err as Error).message); }
  };
  return (<><h1>Offer a service</h1><p role="status">{note}</p>
    {!profile ? (<form onSubmit={run('providers', 'Profile created.')}>
      <label>Business or display name<input name="displayName" required /></label><label>Area<input name="area" required /></label><label>About you<input name="about" /></label><button>Create profile</button></form>
    ) : (<>
      <p>{profile.display_name}: {profile.status.replaceAll('_', ' ').toLowerCase()}</p>
      <details><summary>Edit profile</summary><form onSubmit={run('providers/me/profile', 'Profile saved.')}><label>Business or display name<input name="displayName" defaultValue={profile.display_name} required /></label><label>Area<input name="area" required /></label><label>About you<input name="about" /></label><button>Save profile</button></form></details>
      <form onSubmit={async e => { e.preventDefault(); const data = new FormData(e.currentTarget);
        try { const file = await api('files', data); await api('providers/me/portfolio', { fileId: file.id, caption: data.get('caption') }); setNote('Picture added.'); } catch (err) { setNote((err as Error).message); } }}>
        <label>Picture of your work, shown publicly<input name="file" type="file" accept="image/jpeg,image/png" required /></label><label>Caption<input name="caption" /></label><button>Add picture</button></form>
      <form onSubmit={run('providers/me/services', 'Service added.')}>
        <label>Category<select name="categoryId" required>{cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>Service<input name="title" required /></label><label>Description<input name="description" /></label><button>Add service</button></form>
      <form onSubmit={async e => { e.preventDefault(); const data = new FormData(e.currentTarget);
        try { const file = await api('files', data); await api('providers/me/documents', { fileId: file.id, kind: data.get('kind') }); setNote('Document uploaded.'); } catch (err) { setNote((err as Error).message); } }}>
        <label>Document<select name="kind"><option value="GOVERNMENT_ID">Government ID</option><option value="STUDENT_ID">Student ID</option><option value="WORK_SAMPLE">Sample of past work</option></select></label>
        <label>PDF or photo<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png" required /></label><button>Upload document</button></form>
      <form onSubmit={run('providers/me/submit', 'Sent for approval.')}><button>Send for approval</button></form>
    </>)}
  </>);
}
