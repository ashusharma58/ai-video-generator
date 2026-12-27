import {readSignedRequest} from '@/lib/instagram/secrets';
import {instagramSetup} from '@/lib/instagram/settings';

/** Who a message from Meta is about, once its signature has been checked. These arrive without a session. */
export async function aboutWhom(request: Request): Promise<string | null> {
  const setup = instagramSetup();
  if (!setup.ready || Number(request.headers.get('content-length') ?? 0) > 10_000) return null;
  const signed = (await request.formData().catch(() => null))?.get('signed_request');
  return typeof signed === 'string' ? readSignedRequest(signed, setup.settings.appSecret)?.userId ?? null : null;
}
