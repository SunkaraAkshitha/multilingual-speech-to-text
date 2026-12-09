import React from 'react';
import { CalendarCheck2, Clock, Cpu, FileText } from 'lucide-react';

function formatTotalDuration(seconds) {
  const total = Math.round(Number(seconds || 0));
  if (total < 60) return `${total}s`;
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}m ${secs}s`;
}

export function StatsCards({ stats, health }) {
  const cards = [
    {
      label: 'Total Transcriptions',
      value: stats.total_count ?? 0,
      icon: FileText,
      tone: 'indigo',
    },
    {
      label: "Today's Transcriptions",
      value: stats.today_count ?? 0,
      icon: CalendarCheck2,
      tone: 'green',
    },
    {
      label: 'Total Audio Processed',
      value: formatTotalDuration(stats.total_duration),
      icon: Clock,
      tone: 'amber',
    },
    {
      label: 'Speech AI Engine',
      value: health?.whisper_model_size ? `Whisper ${health.whisper_model_size}` : 'Faster-Whisper',
      icon: Cpu,
      tone: 'slate',
    },
  ];

  return (
    <section className="stats-grid" aria-label="Dashboard overview">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div key={card.label} className="stat-card">
            <div>
              <div className="stat-label">{card.label}</div>
              <div className="stat-value">{card.value}</div>
            </div>
            <div className={`stat-icon ${card.tone}`}>
              <Icon size={22} />
            </div>
          </div>
        );
      })}
    </section>
  );
}
