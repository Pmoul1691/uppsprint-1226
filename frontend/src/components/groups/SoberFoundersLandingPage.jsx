import MetaDescription from '../MetaDescription';
import SharedRoomPreview from '../shared/SharedRoomPreview';
import { SOBER_FOUNDERS_PATH } from '@/lib/soberFounders';
import { SITE_BRANDS } from '@/lib/siteBrand';
import PublicEntryTemplate from '../shared/PublicEntryTemplate';
import { SIGNED_OUT_HOME_HERO } from '../shared/sharedEntryContent';

const description =
  'A welcoming work room for Sober Founders. Name what you will finish, then join the Room.';

export default function SoberFoundersLandingPage({ user }) {
  const redirect = encodeURIComponent(SOBER_FOUNDERS_PATH);
  const destination = user
    ? SOBER_FOUNDERS_PATH
    : `/auth?mode=signup&redirect=${redirect}`;

  return (
    <>
      <MetaDescription
        title="Sober Founders | A Room to do focused work"
        description={!user ? SIGNED_OUT_HOME_HERO.description : description}
        canonicalUrl="https://soberfounders.upsprint.io/"
        image="https://soberfounders.upsprint.io/brands/sober-founders.png"
        noSuffix
      />
      <PublicEntryTemplate
        contentKey="soberfounders"
        heroCopy={!user ? SIGNED_OUT_HOME_HERO : undefined}
        brandOverride={SITE_BRANDS.soberfounders}
        destination={destination}
        homeDestination={SOBER_FOUNDERS_PATH}
        signInDestination={user ? null : `/auth?mode=login&redirect=${redirect}`}
        actionTestId="button-join-sober-founders-room"
        signInTestId="link-sober-founders-sign-in"
        pageTestId="sober-founders-landing"
        preview={<SharedRoomPreview />}
        previewTestId="sober-founders-room-preview"
        previewCaption="Room preview. Illustrative example, not live attendance."
      />
    </>
  );
}
