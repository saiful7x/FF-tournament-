import { useMemo, useState } from 'react';
import { Award, Trophy } from 'lucide-react';
import { UserProfile } from '../lib/types';

interface LeaderboardViewProps {
  profile: UserProfile;
  players: UserProfile[];
}

type SortKey = 'totalEarned' | 'kills' | 'wins' | 'matchesPlayed';

export function LeaderboardView({ profile, players }: LeaderboardViewProps) {
  const [sortBy, setSortBy] = useState<SortKey>('totalEarned');
  const [search, setSearch] = useState('');

  const sortedPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...players]
      .filter((p) => {
        if (!q) return true;
        return (
          p.displayName.toLowerCase().includes(q) ||
          p.playerCode.toLowerCase().includes(q) ||
          (p.ffIgn || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b[sortBy] || 0) - (a[sortBy] || 0));
  }, [players, sortBy, search]);

  const myRank = useMemo(() => {
    const ordered = [...players].sort((a, b) => b.totalEarned - a.totalEarned);
    const idx = ordered.findIndex((p) => p.uid === profile.uid);
    return idx >= 0 ? idx + 1 : 1;
  }, [players, profile.uid]);

  return (
    <div className="space-y-6">
      {/* Personal Standing Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl glass-panel space-y-1">
          <div className="text-xs text-emerald-200/65">Your Global Rank</div>
          <div className="text-2xl font-bold text-emerald-400 tabular-nums">#{myRank}</div>
        </div>
        <div className="p-4 rounded-xl glass-panel space-y-1">
          <div className="text-xs text-emerald-200/65">Total Earned</div>
          <div className="text-2xl font-bold text-emerald-400 tabular-nums">
            ৳{profile.totalEarned.toLocaleString()}
          </div>
        </div>
        <div className="p-4 rounded-xl glass-panel space-y-1">
          <div className="text-xs text-emerald-200/65">Career Kills</div>
          <div className="text-2xl font-bold text-white tabular-nums">{profile.kills}</div>
        </div>
        <div className="p-4 rounded-xl glass-panel space-y-1">
          <div className="text-xs text-emerald-200/65">Booyahs / Wins</div>
          <div className="text-2xl font-bold text-white tabular-nums">{profile.wins}</div>
        </div>
      </section>

      {/* Global Standings */}
      <section className="rounded-2xl glass-panel overflow-hidden">
        <div className="px-6 py-4 border-b border-emerald-500/20 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-emerald-400" />
            <h1 className="text-sm font-bold text-white">Arena Leaderboards</h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, IGN, or FF-UID..."
              className="px-3 py-2 rounded-lg bg-[#040807]/85 border border-emerald-500/25 text-xs text-white placeholder:text-emerald-200/35 focus:outline-none focus:border-emerald-400"
            />
            <div className="flex items-center gap-1 p-1 glass-subpanel rounded-xl">
              {(
                [
                  ['totalEarned', 'Winnings'],
                  ['kills', 'Kills'],
                  ['wins', 'Wins'],
                  ['matchesPlayed', 'Matches'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSortBy(key)}
                  className={`min-h-[36px] px-2.5 py-1 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    sortBy === key
                      ? 'bg-emerald-500 text-[#040807] font-semibold'
                      : 'text-emerald-100/70 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#040807]/90 text-emerald-200/65 border-b border-emerald-500/20">
              <tr>
                <th className="py-3 px-4 font-medium">Rank</th>
                <th className="py-3 px-4 font-medium">Unique ID</th>
                <th className="py-3 px-4 font-medium">Player / FF IGN</th>
                <th className="py-3 px-4 font-medium text-right">Matches</th>
                <th className="py-3 px-4 font-medium text-right">Wins</th>
                <th className="py-3 px-4 font-medium text-right">Kills</th>
                <th className="py-3 px-4 font-medium text-right">Total Won</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-emerald-500/15">
              {sortedPlayers.map((player, index) => {
                const isSelf = player.uid === profile.uid;
                return (
                  <tr
                    key={player.uid}
                    className={isSelf ? 'bg-emerald-500/15' : 'hover:bg-emerald-500/10'}
                  >
                    <td className="py-3 px-4 tabular-nums font-bold text-white">
                      <span className="inline-flex items-center gap-1.5">
                        {index === 0 && <Award className="w-3.5 h-3.5 text-amber-300" />}
                        #{index + 1}
                      </span>
                    </td>
                    <td className="py-3 px-4 tabular-nums text-emerald-400 font-medium">
                      {player.playerCode}
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-white font-semibold">
                        {player.displayName} {isSelf ? '(You)' : ''}
                      </div>
                      <div className="text-[11px] text-emerald-200/55">
                        IGN: {player.ffIgn || 'Unlinked'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-emerald-100/80">
                      {player.matchesPlayed}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-emerald-100">
                      {player.wins}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-emerald-100">
                      {player.kills}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-bold text-emerald-400">
                      ৳{player.totalEarned.toLocaleString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
