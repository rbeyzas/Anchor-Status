import { handleReporterApplication } from '@/lib/reporter-application';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return handleReporterApplication(request, {
    token: process.env.TELEGRAM_BOT_TOKEN ?? '',
    chatIds: process.env.TELEGRAM_CHAT_IDS ?? '',
  });
}
