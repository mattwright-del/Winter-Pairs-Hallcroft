import { useEffect, useState } from 'react';
import { Trophy, CheckCircle2, AlertCircle } from 'lucide-react';
import { supabase } from './lib/supabase';

export default function App() {
  const [status, setStatus] = useState<'loading' | 'connected' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<string>('');

  useEffect(() => {
    async function checkConnection() {
      const { error } = await supabase.from('seasons').select('id').limit(1);
      if (error) {
        setStatus('error');
        setErrorMessage(error.message);
      } else {
        setStatus('connected');
      }
    }
    void checkConnection();
  }, []);

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 max-w-md w-full text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center mx-auto">
          <Trophy className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Hallcroft Winter Pairs</h1>
        <p className="text-sm text-slate-500">League, Match & Peg Tracker</p>

        {status === 'loading' && (
          <div className="text-sm text-slate-500 py-2">Testing Supabase connection...</div>
        )}

        {status === 'connected' && (
          <div className="flex items-center justify-center gap-2 text-sm font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Supabase Connected & Ready!</span>
          </div>
        )}

        {status === 'error' && (
          <div className="flex items-start gap-2 text-left text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>Connection error: {errorMessage}</span>
          </div>
        )}
      </div>
    </div>
  );
}
