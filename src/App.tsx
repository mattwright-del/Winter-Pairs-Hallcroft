import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AdminProvider, useAdmin } from './context/AdminContext';
import { Layout } from './components/Layout';
import { LeaguePage } from './pages/LeaguePage';
import { RoundsPage } from './pages/RoundsPage';
import { AnglersPage } from './pages/AnglersPage';
import { PegsPage } from './pages/PegsPage';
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
  const [loadingSeasons, setLoadingSeasons] = useState(true);
  const location = useLocation();
  const navigate = useNavigate();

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
    setLoadingSeasons(false);
  }, []);

  useEffect(() => {
    void loadSeasons();
  }, [loadSeasons]);

  const handleSeasonChange = useCallback(
    (nextSeason: SeasonFilter) => {
      setSelectedSeason(nextSeason);
      if (
        nextSeason === 'ALL' &&
        (location.pathname === '/' || location.pathname === '/rounds')
      ) {
        navigate('/anglers', { replace: true });
      }
    },
    [location.pathname, navigate]
  );

  const isAllTime = !loadingSeasons && seasons.length > 0 && selectedSeason === 'ALL';

  return (
    <Layout
      seasons={seasons}
      selectedSeason={selectedSeason}
      onSeasonChange={handleSeasonChange}
    >
      <Routes>
        <Route
          path="/"
          element={
            isAllTime ? (
              <Navigate to="/anglers" replace />
            ) : (
              <LeaguePage
                seasons={seasons}
                selectedSeason={selectedSeason}
              />
            )
          }
        />
        <Route
          path="/rounds"
          element={
            isAllTime ? (
              <Navigate to="/anglers" replace />
            ) : (
              <RoundsPage
                seasons={seasons}
                selectedSeason={selectedSeason}
              />
            )
          }
        />
        <Route
          path="/anglers"
          element={<AnglersPage selectedSeason={selectedSeason} />}
        />
        <Route
          path="/pegs"
          element={<PegsPage selectedSeason={selectedSeason} />}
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
