'use client';

import { FeatureFlag } from '@/lib/featureFlag';
import { useTypedSelector } from '@/lib/hooks/store';
import { useLaunchedReferralPartner } from '@/lib/hooks/useLaunchedReferralPartner';
import { useLocale } from 'next-intl';
import PartnerSurveyBanner, {
  getPartnerSurvey,
  getPartnerSurveyByName,
} from './PartnerSurveyBanner';
import RedesignNewsBanner from './RedesignNewsBanner';

// The one banner slot beneath the TopBar. Bumble and Badoo members, and visitors referred by
// Bumble or Badoo (so the survey reaches people before they sign up), get their partner survey in
// place of the redesign news. A member's own partner wins over a referral. Everyone else gets the
// news.
export default function TopBanner() {
  const locale = useLocale();
  const partnerAccesses = useTypedSelector((state) => state.partnerAccesses);
  const referralPartner = useLaunchedReferralPartner();

  const partnerSurvey =
    FeatureFlag.isPartnerSurveyBannerEnabled() && locale === 'en'
      ? (getPartnerSurvey(partnerAccesses) ?? getPartnerSurveyByName(referralPartner?.name))
      : undefined;

  if (partnerSurvey) return <PartnerSurveyBanner survey={partnerSurvey} />;

  return FeatureFlag.isRedesignNewsBannerEnabled() ? <RedesignNewsBanner /> : null;
}
