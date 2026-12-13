import { useState } from 'react';
import { useParams } from 'react-router';
import type { Route } from './+types/partners';
import { assertLocaleParam } from '../config/site';
import { CALC_DEFAULT_PRICE, type CalcPrice } from '../config/partners-content';
import { pageMeta, SeoLinks } from '../seo';
import { PartnersNav } from '../components/partners/partners-nav';
import { PartnersHero } from '../components/partners/hero';
import { HookSection } from '../components/partners/hook-section';
import { Calculator } from '../components/partners/calculator';
import { Journey } from '../components/partners/journey';
import { ProductTabs } from '../components/partners/product-tabs';
import { Objection } from '../components/partners/objection';
import { Benefits } from '../components/partners/benefits';
import { Scarcity } from '../components/partners/scarcity';
import { ApplySection } from '../components/partners/apply-section';
import { Conclusion } from '../components/partners/conclusion';
import { PartnersFooter } from '../components/partners/partners-footer';

export function loader({ params }: Route.LoaderArgs): null {
  assertLocaleParam(params.locale);
  return null;
}

export function meta({ params }: Route.MetaArgs) {
  return pageMeta(params.locale, 'partnersPage');
}

export default function Partners() {
  const params = useParams();
  // Cross-section coupling: the calculator's live price-chip
  // selection feeds the product-tabs panel's "Cena" field, so both need to
  // share state at the page level -- neither section owns the other.
  const [price, setPrice] = useState<CalcPrice>(CALC_DEFAULT_PRICE);

  return (
    <>
      <PartnersNav />
      <main>
        <PartnersHero />
        <HookSection calculatorSlot={<Calculator onPriceChange={setPrice} />} />
        <Journey />
        <ProductTabs price={price} />
        <Objection />
        <Benefits />
        <Scarcity />
        <ApplySection />
        <Conclusion />
        <SeoLinks page="/partneri" localeParam={params.locale} />
      </main>
      <PartnersFooter />
    </>
  );
}
