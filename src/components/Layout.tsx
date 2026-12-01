import { useState, type FormEvent, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { Trophy, Calendar, Users, MapPin, Settings, Lock, Unlock, X } from 'lucide-react';
import { useAdmin } from '../context/AdminContext';
import type { Season, SeasonFilter } from '../types/database';

interface LayoutProps {
  children: ReactNode;
  seasons: Season[];
  selectedSeason: SeasonFilter;
  onSeasonChange: (seasonId: SeasonFilter) => void;
}

export function Layout({
  children,
  seasons,
  selectedSeason,
  onSeasonChange,
}: LayoutProps) {
  const { isAdmin, unlockAdmin, lockAdmin } = useAdmin();
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  function handlePinSubmit(e: FormEvent) {
    e.preventDefault();
    if (unlockAdmin(pinInput)) {
      setPinInput('');
      setPinError('');
      setShowPinModal(false);
    } else {
      setPinError('Incorrect PIN. Try again.');
    }
  }

  function handleLockClick() {
    if (isAdmin) {
      lockAdmin();
    } else {
      setPinError('');
      setPinInput('');
      setShowPinModal(true);
    }
  }

  const isAllTime = seasons.length > 0 && selectedSeason === 'ALL';

  const navItems = [
    { to: '/', label: 'League', icon: Trophy, seasonOnly: true },
    { to: '/rounds', label: 'Rounds', icon: Calendar, seasonOnly: true },
    { to: '/anglers', label: 'Anglers', icon: Users, seasonOnly: false },
    { to: '/pegs', label: 'Pegs', icon: MapPin, seasonOnly: false },
    ...(isAdmin ? [{ to: '/setup', label: 'Setup', icon: Settings, seasonOnly: false }] : []),
  ];

  return (
    <div
      className="min-h-screen bg-slate-100 text-slate-900 flex flex-col"
      style={{ paddingBottom: 'calc(5rem + env(safe-area-inset-bottom))' }}
    >
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-slate-900 text-white border-b border-slate-800 shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold tracking-tight truncate">
              Hallcroft Winter Pairs
            </h1>
            <p className="text-[11px] text-slate-400 truncate">
              {isAllTime
                ? 'All-Time Stats • Moat & Croft/Bridge'
                : '29 Pairs • 6 Rounds • Moat & Croft/Bridge'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="Select season"
              value={selectedSeason}
              onChange={(e) => onSeasonChange(e.target.value as SeasonFilter)}
              className="bg-slate-800 text-white text-xs sm:text-sm font-medium rounded-lg px-2.5 py-1.5 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-400"
            >
              {seasons.map((season) => (
                <option key={season.id} value={season.id}>
                  {season.name}
                </option>
              ))}
              <option value="ALL">All-Time</option>
            </select>

            <button
              type="button"
              onClick={handleLockClick}
              title={isAdmin ? 'Lock Admin Mode' : 'Unlock Admin Mode'}
              className={`p-2 rounded-lg border text-xs font-medium transition ${
                isAdmin
                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                  : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
              }`}
            >
              {isAdmin ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-4 py-4">
        {children}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 shadow-lg"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="max-w-5xl mx-auto flex items-stretch justify-around">
          {navItems.map(({ to, label, icon: Icon, seasonOnly }) => {
            const isDisabled = isAllTime && seasonOnly;

            if (isDisabled) {
              return (
                <div
                  key={to}
                  aria-disabled="true"
                  title="Select a season to view"
                  className="flex-1 flex flex-col items-center justify-center py-2 text-[11px] font-medium text-slate-300 opacity-50 cursor-not-allowed select-none"
                >
                  <Icon className="w-5 h-5 mb-0.5" />
                  <span>{label}</span>
                </div>
              );
            }

            return (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                className={({ isActive }) =>
                  `flex-1 flex flex-col items-center justify-center py-2 text-[11px] font-medium transition ${
                    isActive
                      ? 'text-slate-950 bg-amber-50 border-t-2 border-amber-500'
                      : 'text-slate-500 hover:text-slate-800'
                  }`
                }
              >
                <Icon className="w-5 h-5 mb-0.5" />
                <span>{label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      {/* Admin PIN Modal */}
      {showPinModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-xs w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-slate-700" />
                <h2 className="font-bold text-slate-900">Admin Unlock</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowPinModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePinSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Enter Admin PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  autoFocus
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="••••"
                  className="w-full px-3 py-2 text-center tracking-widest text-lg font-semibold border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              {pinError && (
                <p className="text-xs text-red-600 font-medium">{pinError}</p>
              )}

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition"
              >
                Unlock Controls
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
