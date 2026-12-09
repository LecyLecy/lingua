import { AmbientBackground } from '@/components/ambient-background';
import { TopNav } from '@/components/top-nav';
import { AiChat8VoiceComposer } from '@/components/ai-chat-8-voice-composer';

export function HomePage() {
  return (
    <div className="relative isolate flex min-h-dvh flex-col bg-background text-foreground">
      <AmbientBackground />
      <TopNav activePage="home" />
      <main className="flex w-full flex-1 flex-col px-4 pt-6 pb-5 sm:px-8 sm:pt-8 sm:pb-7">
        <AiChat8VoiceComposer />
      </main>
    </div>
  );
}
