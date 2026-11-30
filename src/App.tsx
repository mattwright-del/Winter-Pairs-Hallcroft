import { useCallback, useEffect, useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AdminProvider, useAdmin } from './context/AdminContext';
import { Layout } from './components/Layout';
import { LeaguePage } from './pages/LeaguePage';
import { supabase } from './lib/supabase';
import type { Season, SeasonFilter } from './types/database';

function PlaceholderView({ title, description }: { title: string; description: string }) {
  const { isAdmin } = useAdmin();
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-slate-900">{title}</h2>
        <span
          className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
            isAdmin
              ? 'bg-amber-100 text-amber-800'
              : 'bg-slate-100 text-slate-600'
          }`}
        >
          {isAdmin ? 'Admin Mode' : 'Spectator View'}
        </span>
      </div>
      <p className="text-sm text-slate-500">{description}</p>
    </div>
  );
}

function AppContent() {
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [selectedSeason, setSelectedSeason] = useState<SeasonFilter>('ALL');

  const loadSeasons = useCallback(async (selectId?: string) => {
    const { data } = await supabase
      .from('seasons')
      .select('*')
      .order('created_at', { ascending: false });

    if (data && data.length > 0) {
      const typedSeasons = data as Season[];
      setSeasons(typedSeasons);
      if (selectId) {
        setSelectedSeason(selectId);
      } else {
        setSelectedSeason((prev) => {
          if (prev !== 'ALL' && typedSeasons.some((s) => s.id === prev)) {
            return prev;
          }
          const active = typedSeasons.find((s) => s.is_active) ?? typedSeasons[0];
          return active.id;
        });
      }
    }
  }, []);

  useEffect(() => {
    void loadSeasons();
  }, [loadSeasons]);

  return (
    <Layout
      seasons={seasons}
      selectedSeason={selectedSeason}
      onSeasonChange={setSelectedSeason}
    >
      <Routes>
        <Route
          path="/"
          element={
            <LeaguePage
              seasons={seasons}
              selectedSeason={selectedSeason}
            />
          }
        />
        <Route
          path="/rounds"
          element={
            <PlaceholderView
              title="Match Rounds & Weigh-In Sheet"
              description="6 rounds per winter. Enter pegs, 5-peg sections, substitutes, and weights for all 29 pairs."
            />
          }
        />
        <Route
          path="/anglers"
          element={
            <PlaceholderView
              title="Individual Angler Stats"
              description="Individual weights, averages, section wins, DNWs, and tap-to-open match history."
            />
          }
        />
        <Route
          path="/pegs"
          element={
            <PlaceholderView
              title="Peg Form Guide"
              description="Moat (Outer), Bridge (Outer), and Croft form and match history."
            />
          }
        />
        <Route
          path="/setup"
          element={
            <PlaceholderView
              title="Season & Venue Setup"
              description="Create seasons, generate Hallcroft pegs, and manage your 29 pairs."
            />
          }
        />
      </Routes>
    </Layout>
  );
}

export default function App() {
  return (
    <AdminProvider>
      <AppContent />
    </AdminProvider>
  );
}
