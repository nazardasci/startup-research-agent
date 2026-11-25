import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { isTerminal, mergeJob, mergeRuns } from "../../../web/src/lib/jobs/progress.ts";
import { activeTrack, type IdeaDetail } from "./idea-detail";
import { fetchIdeaDetail, fetchJobState } from "./ideas";
import { supabase } from "./supabase";
import type { Locale } from "./translate";

// Fikir ilerlemesi, web'deki JobProgress ile aynı kurallar:
//   - Realtime ile jobs ve agent_runs değişiklikleri dinlenir; her bildirimden
//     sonra durum veritabanından okunur (bildirim içeriğine güvenilmez).
//   - Realtime bağlanamaz ya da koparsa 3 sn'de bir yenilenir.
//   - Uygulama arka plandan dönünce durum yeniden okunur.
//   - İzlenen iş: süren derin araştırma, yoksa süren tarama. İş bitince
//     (done/partial/failed) dinleme durur ve fikrin tamamı yeniden okunur
//     (ön rapor, karar durumu, sürümler, detaylı rapor id'si).

const POLL_MS = 3000;
const CONNECT_TIMEOUT_MS = 5000;
const REFRESH_DEBOUNCE_MS = 250;

export type LiveMode = "connecting" | "live" | "polling";

export function useIdeaProgress(id: string, locale: Locale) {
  const [data, setData] = useState<IdeaDetail | null | undefined>(undefined);
  const [error, setError] = useState(false);
  const [mode, setMode] = useState<LiveMode>("connecting");
  const [refreshing, setRefreshing] = useState(false);
  const generation = useRef(0);

  // İlk yükleme ve tam yenileme (yeni sürüm / yeni iş açıldıysa onu da bulur)
  const loadAll = useCallback(async () => {
    const mine = ++generation.current;
    try {
      const next = await fetchIdeaDetail(id, locale);
      if (mine !== generation.current) return;
      setData(next);
      setError(false);
    } catch {
      if (mine === generation.current) setError(true);
    }
  }, [id, locale]);

  useEffect(() => {
    let active = true;
    fetchIdeaDetail(id, locale).then(
      (next) => active && setData(next),
      () => active && setError(true),
    );
    return () => {
      active = false;
    };
  }, [id, locale]);

  const track = activeTrack(data);
  const jobId = track?.job.id ?? null;
  const terminal = !track;

  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let debounce: ReturnType<typeof setTimeout> | undefined;

    const refresh = async () => {
      try {
        const state = await fetchJobState(jobId);
        if (cancelled) return;
        setError(false);
        // İş bitti: rapor ve karar durumu için hepsi yeniden okunur
        if (state.job && isTerminal(state.job.status)) {
          await loadAll();
          return;
        }
        setData((prev) => {
          if (!prev) return prev;
          const update = (current: IdeaDetail["scan"]) =>
            current && current.job.id === jobId
              ? {
                  job: state.job ? mergeJob(current.job, state.job) : current.job,
                  runs: mergeRuns(current.runs, Object.values(state.runs)),
                }
              : current;
          return { ...prev, scan: update(prev.scan), deep: update(prev.deep) };
        });
      } catch {
        if (!cancelled) setError(true);
      }
    };
    const scheduleRefresh = () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => void refresh(), REFRESH_DEBOUNCE_MS);
    };
    const startPolling = () => {
      if (cancelled || pollTimer) return;
      setMode("polling");
      void refresh();
      pollTimer = setInterval(() => void refresh(), POLL_MS);
    };
    const stopPolling = () => {
      clearInterval(pollTimer);
      pollTimer = undefined;
    };

    const connectTimer = setTimeout(startPolling, CONNECT_TIMEOUT_MS);
    const channel = supabase
      .channel(`mobile-job-progress:${jobId}`, { config: { postgres_changes_options: { wait: true } } })
      .on("postgres_changes", { event: "*", schema: "public", table: "jobs", filter: `id=eq.${jobId}` }, scheduleRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "agent_runs", filter: `job_id=eq.${jobId}` }, scheduleRefresh)
      .subscribe((status) => {
        if (cancelled) return;
        if (status === "SUBSCRIBED") {
          clearTimeout(connectTimer);
          stopPolling();
          setMode("live");
          // Yükleme ile abonelik arasında kaçan değişiklikler için
          void refresh();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          clearTimeout(connectTimer);
          startPolling();
        }
      });

    // Arka plandan dönünce: bağlantı kopmuş olabilir, durum yeniden okunur
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
    });

    return () => {
      cancelled = true;
      clearTimeout(connectTimer);
      clearTimeout(debounce);
      stopPolling();
      appState.remove();
      void supabase.removeChannel(channel);
    };
  }, [jobId, loadAll]);

  // Süren iş yoksa arka plandan dönüşte tam okuma (ör. web'den karar verildi)
  useEffect(() => {
    if (!terminal) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void loadAll();
    });
    return () => sub.remove();
  }, [terminal, loadAll]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await loadAll();
    setRefreshing(false);
  }, [loadAll]);

  return { data, error, mode, refreshing, refresh };
}
