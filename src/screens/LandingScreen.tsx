import { useState, type CSSProperties, type FormEvent } from 'react';
import {
  ArrowRight,
  Clock,
  HelpCircle,
  Plus,
  RefreshCw,
  Timer,
  Trophy,
  Users,
} from 'lucide-react';
import { AppShell } from '../components/layout/AppShell.tsx';
import { Card } from '../components/ui/Card.tsx';
import { Input } from '../components/ui/Input.tsx';
import { Button } from '../components/ui/Button.tsx';
import { StatusBanner } from '../components/ui/StatusBanner.tsx';
import { HowToPlayModal } from '../components/game/HowToPlayModal.tsx';
import { GAME_CONFIG } from '../config/gameConfig.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import {
  normalizeNickname,
  normalizeRoomCode,
  validateNickname,
  validateRoomCode,
} from '../lib/formatters.ts';
import type { AuthStatus } from '../types/game.ts';

interface LandingScreenProps {
  initialNickname: string;
  initialRoomCode: string;
  authStatus: AuthStatus;
  authError: string | null;
  globalNotice: string | null;
  onRetryAuth: () => void;
  onCreateRoom: (nickname: string) => Promise<void>;
  onJoinRoom: (code: string, nickname: string) => Promise<void>;
}

export function LandingScreen({
  initialNickname,
  initialRoomCode,
  authStatus,
  authError,
  globalNotice,
  onRetryAuth,
  onCreateRoom,
  onJoinRoom,
}: LandingScreenProps) {
  const { locale, t } = useI18n();
  const [nickname, setNickname] = useState(initialNickname);
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [nicknameError, setNicknameError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'create' | 'join' | null>(null);
  const [howToPlayOpen, setHowToPlayOpen] = useState(false);

  const isAuthBlocking = authStatus === 'unconfigured' || authStatus === 'error';
  const isBusy = busyAction !== null;

  async function handleCreate() {
    setActionError(null);
    const nickErr = validateNickname(nickname, locale);
    setNicknameError(nickErr);
    if (nickErr) return;

    const cleaned = normalizeNickname(nickname);
    setNickname(cleaned);
    setBusyAction('create');

    try {
      await onCreateRoom(cleaned);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleJoin(event: FormEvent) {
    event.preventDefault();
    setActionError(null);

    const nickErr = validateNickname(nickname, locale);
    const nextCodeError = validateRoomCode(roomCode, locale);
    setNicknameError(nickErr);
    setCodeError(nextCodeError);
    if (nickErr || nextCodeError) return;

    const cleanedNick = normalizeNickname(nickname);
    const cleanedCode = normalizeRoomCode(roomCode);
    setNickname(cleanedNick);
    setRoomCode(cleanedCode);
    setBusyAction('join');

    try {
      await onJoinRoom(cleanedCode, cleanedNick);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <AppShell
      maxWidthClass="max-w-[1280px]"
      screenKey="landing"
      topRight={
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<HelpCircle className="h-4 w-4" aria-hidden="true" />}
          onClick={() => setHowToPlayOpen(true)}
        >
          {t.landing.rulesButton}
        </Button>
      }
    >
      <div className="flex-1 flex flex-col justify-center">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 xl:gap-12 items-center">
          {/* Left Hero & Actions Column */}
          <div className="lg:col-span-7 space-y-6">
            <section className="space-y-4 anim-hero-reveal">
              <div className="inline-flex items-center gap-2 rounded-full bg-[#0057FF]/22 border border-[#7FB0FF]/35 px-3.5 py-1.5 text-xs font-bold text-[#E8EFFF]">
                <span className="h-2 w-2 rounded-full bg-[#FF6B4A]" aria-hidden="true" />
                <span>{t.landing.badgeTag}</span>
              </div>

              <h1 className="font-display text-[clamp(2.6rem,5.8vw,4.35rem)] font-extrabold tracking-[-0.04em] leading-[0.98]">
                <span className="text-white">TIME </span>
                <span className="text-[#7FB0FF]">GUESS</span>
              </h1>

              <p className="max-w-xl text-base sm:text-lg leading-relaxed text-[#C8D6F4]">
                {t.brand.subtitle}
              </p>
            </section>

            {/* System & Global Notices */}
            {authStatus === 'unconfigured' ? (
              <StatusBanner tone="info">
                <span className="font-bold text-white">
                  {t.landing.supabaseUnconfiguredTitle}
                </span>{' '}
                {t.landing.supabaseUnconfiguredBody}
              </StatusBanner>
            ) : null}

            {authStatus === 'error' && authError ? (
              <StatusBanner
                tone="error"
                action={
                  <button
                    type="button"
                    onClick={onRetryAuth}
                    className="inline-flex items-center gap-1 rounded-[8px] px-2.5 py-1 text-[11px] font-bold bg-white/12 text-[#FEE2E2] hover:bg-white/20 transition-colors"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    {t.common.retry}
                  </button>
                }
              >
                {authError}
              </StatusBanner>
            ) : null}

            {globalNotice ? <StatusBanner tone="info">{globalNotice}</StatusBanner> : null}

            {/* Primary Liquid Glass Entry Card */}
            <Card
              style={{ '--stagger': 1 } as CSSProperties}
              className="anim-surface-enter rounded-[24px] p-5 sm:p-6 space-y-5"
            >
              {actionError ? <StatusBanner tone="error">{actionError}</StatusBanner> : null}

              <Input
                label={t.landing.nicknameLabel}
                name="nickname"
                placeholder={t.landing.nicknamePlaceholder}
                maxLength={GAME_CONFIG.NICKNAME_MAX_LENGTH}
                autoComplete="nickname"
                value={nickname}
                error={nicknameError}
                onChange={(event) => {
                  setNickname(event.target.value);
                  if (nicknameError) setNicknameError(null);
                  if (actionError) setActionError(null);
                }}
                onBlur={() => setNickname((prev) => normalizeNickname(prev))}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Create Room Block (Cobalt Glass) */}
                <div className="flex flex-col justify-between gap-4 rounded-[18px] bg-[#0057FF]/14 border border-[#7FB0FF]/28 p-4 transition-[border-color,background-color] duration-200 hover:bg-[#0057FF]/18 hover:border-[#7FB0FF]/42">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-[#7FB0FF]">
                      <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <h2 className="font-display text-sm font-extrabold text-white">
                        {t.landing.createSectionTitle}
                      </h2>
                    </div>
                    <p className="text-xs leading-relaxed text-[#C8D6F4]">
                      {t.landing.createSectionDesc}
                    </p>
                  </div>

                  <Button
                    fullWidth
                    size="lg"
                    variant="primary"
                    loading={busyAction === 'create'}
                    disabled={isBusy || isAuthBlocking || authStatus === 'loading'}
                    leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => void handleCreate()}
                  >
                    {t.landing.createRoom}
                  </Button>
                </div>

                {/* Join Room Block (Coral Glass) */}
                <form
                  onSubmit={(event) => void handleJoin(event)}
                  className="flex flex-col justify-between gap-3 rounded-[18px] bg-[#FF6B4A]/12 border border-[#FF947A]/28 p-4 transition-[border-color,background-color] duration-200 hover:bg-[#FF6B4A]/16 hover:border-[#FF947A]/42"
                  noValidate
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-[#FF947A]">
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <h2 className="font-display text-sm font-extrabold text-white">
                        {t.landing.joinSectionTitle}
                      </h2>
                    </div>
                    <p className="text-xs leading-relaxed text-[#C8D6F4]">
                      {t.landing.joinSectionDesc}
                    </p>
                  </div>

                  <div className="space-y-3">
                    <Input
                      label={t.landing.roomCodeLabel}
                      name="roomCode"
                      mono
                      placeholder={t.landing.roomCodePlaceholder}
                      maxLength={GAME_CONFIG.ROOM_CODE_LENGTH}
                      autoComplete="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      value={roomCode}
                      error={codeError}
                      onChange={(event) => {
                        setRoomCode(normalizeRoomCode(event.target.value));
                        if (codeError) setCodeError(null);
                        if (actionError) setActionError(null);
                      }}
                    />

                    <Button
                      type="submit"
                      fullWidth
                      size="lg"
                      variant="coral"
                      loading={busyAction === 'join'}
                      disabled={isBusy || isAuthBlocking || authStatus === 'loading'}
                      leftIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                    >
                      {t.landing.joinRoom}
                    </Button>
                  </div>
                </form>
              </div>
            </Card>

            <p className="tabular-nums-mono text-xs font-medium tracking-[0.06em] text-[#9EB4E0]">
              {t.brand.metaLine}
            </p>
          </div>

          {/* Right Liquid Glass Chronometer Showcase */}
          <aside
            style={{ '--stagger': 2 } as CSSProperties}
            aria-label={t.landing.heroDemoTag}
            className="lg:col-span-5 anim-surface-enter"
          >
            <Card interactive className="rounded-[24px] p-6 sm:p-7 space-y-6">
              {/* Top Showcase Header */}
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#0057FF] px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-white">
                  <Timer className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.landing.heroDemoTag}
                </span>
                <span className="tabular-nums-mono rounded-[8px] bg-white/10 border border-white/15 px-2.5 py-1 text-[11px] font-semibold text-[#C8D6F4]">
                  {t.landing.heroDemoRevealLabel}
                </span>
              </div>

              {/* Center Target Readout */}
              <div className="lg-glass-inset relative rounded-[20px] px-5 py-7 text-center overflow-hidden">
                <div
                  className="pointer-events-none absolute right-4 top-4 h-12 w-12 rounded-full border border-white/15 flex items-center justify-center"
                  aria-hidden="true"
                >
                  <div className="h-full w-full rounded-full border-t-2 border-t-[#7FB0FF] anim-chrono-sweep" />
                </div>

                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#9EB4E0]">
                  {t.landing.heroDemoTargetLabel}
                </p>
                <div className="tabular-nums-mono mt-2 text-[clamp(3.25rem,6vw,4.5rem)] font-bold leading-none tracking-[-0.04em] text-white">
                  7.5s
                </div>

                {/* Decorative Progress Track */}
                <div
                  className="mx-auto mt-5 h-2 w-48 max-w-full overflow-hidden rounded-full bg-white/12"
                  aria-hidden="true"
                >
                  <div className="h-full w-full rounded-full bg-[#FF6B4A] anim-tick-bar" />
                </div>
              </div>

              {/* Illustrative Competitive Split */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#C8D6F4]">
                  <span>{t.landing.heroDemoClosestLabel}</span>
                  <Trophy className="h-3.5 w-3.5 text-[#FF947A]" aria-hidden="true" />
                </div>

                <div className="flex items-center justify-between gap-3 rounded-[14px] bg-[#0057FF]/22 border border-[#7FB0FF]/45 px-4 py-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="tabular-nums-mono inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-[#FF6B4A] text-[11px] font-bold text-[#111B36]">
                      1
                    </span>
                    <span className="text-sm font-bold text-white truncate">Deniz</span>
                    <span className="rounded-[6px] bg-[#FF6B4A] px-1.5 py-0.5 text-[10px] font-bold text-[#111B36] shrink-0">
                      {t.landing.heroDemoWinnerTag}
                    </span>
                  </div>
                  <div className="tabular-nums-mono text-right shrink-0">
                    <span className="text-sm font-bold text-white">7.48s</span>
                    <span className="ml-2 text-xs font-semibold text-[#FF947A]">-0.02s</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-[14px] bg-white/[0.06] border border-white/12 px-4 py-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="tabular-nums-mono inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-white/12 text-[11px] font-bold text-[#C8D6F4]">
                      2
                    </span>
                    <span className="text-sm font-semibold text-[#E8EFFF] truncate">Mert</span>
                  </div>
                  <div className="tabular-nums-mono text-right shrink-0">
                    <span className="text-sm font-semibold text-[#E8EFFF]">7.71s</span>
                    <span className="ml-2 text-xs text-[#9EB4E0]">+0.21s</span>
                  </div>
                </div>
              </div>

              {/* Bottom Specs Strip */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="lg-glass-inset rounded-[12px] px-3 py-2.5 text-center">
                  <Clock className="h-3.5 w-3.5 text-[#7FB0FF] mx-auto mb-1" aria-hidden="true" />
                  <div className="tabular-nums-mono text-sm font-bold text-white">3</div>
                  <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#9EB4E0]">
                    {t.howToPlay.roundsLabel}
                  </div>
                </div>
                <div className="lg-glass-inset rounded-[12px] px-3 py-2.5 text-center">
                  <Timer className="h-3.5 w-3.5 text-[#FF947A] mx-auto mb-1" aria-hidden="true" />
                  <div className="tabular-nums-mono text-sm font-bold text-white">1–15s</div>
                  <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#9EB4E0]">
                    {t.howToPlay.rangeLabel}
                  </div>
                </div>
                <div className="lg-glass-inset rounded-[12px] px-3 py-2.5 text-center">
                  <Users className="h-3.5 w-3.5 text-[#7FB0FF] mx-auto mb-1" aria-hidden="true" />
                  <div className="tabular-nums-mono text-sm font-bold text-white">2–8</div>
                  <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#9EB4E0]">
                    {t.howToPlay.playersLabel}
                  </div>
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-[#C8D6F4] text-center">
                {t.landing.heroDemoLiveHint}
              </p>
            </Card>
          </aside>
        </div>
      </div>

      <HowToPlayModal open={howToPlayOpen} onClose={() => setHowToPlayOpen(false)} />
    </AppShell>
  );
}
