import { useParams } from 'react-router';
import type { Route } from './+types/home';
import { assertLocaleParam } from '../config/site';
import { pageMeta, SeoLinks } from '../seo';
import { HomeNav } from '../components/home/home-nav';
import { Hero } from '../components/home/hero';
import { Ticker } from '../components/home/ticker';
import { Problem } from '../components/home/problem';
import { Story } from '../components/home/story';
import { AppSection } from '../components/home/app-section';
import { Collage } from '../components/home/collage';
import { VenuesSection } from '../components/home/venues-section';
import { FinalCta } from '../components/home/final-cta';
import { HomeFooter } from '../components/home/home-footer';

export function loader({ params }: Route.LoaderArgs): null {
  assertLocaleParam(params.locale);
  return null;
}

export function meta({ params }: Route.MetaArgs) {
  return pageMeta(params.locale, 'homepage');
}

export default function Home() {
  const params = useParams();
  return (
    <>
      <HomeNav />
      {/* No id="vrh" here: that id belongs on the hero <section>
          itself (the nav logo's anchor target) — duplicating it on <main>
          would create two elements sharing one id. */}
      <main>
        <Hero />
        <Ticker />
        <Problem />
        <Story />
        <AppSection />
        <Collage />
        <VenuesSection />
        <FinalCta />
        <SeoLinks page="/" localeParam={params.locale} />
      </main>
      <HomeFooter />
    </>
  );
}
