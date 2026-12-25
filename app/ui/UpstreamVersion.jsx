// The running version under the logo and, when this fork is behind upstream, upstream's.

import '../assets/Inter-Regular.ttf';
import { useEffect, useState } from 'react';
import { newerRelease } from '../state/upstream.js';
import { VERSION } from '../version.js';
import { Icon } from './Icon.jsx';
import { colors } from './colors.js';
import { Http, Text, View } from '@ps5-react/core';

const CHECK_DELAY_MS = 4e3;
const TEXT = { fontFamily: 'Inter-Regular', fontSize: 16, lineHeight: 18, color: '#8a8a94' };

export function UpstreamVersion() {
  const [latest, setLatest] = useState(null);
  useEffect(() => {
    const id = setTimeout(async () => setLatest(await newerRelease({ http: Http, version: VERSION })), CHECK_DELAY_MS);
    return () => clearTimeout(id);
  }, []);
  return <View style={{ position: 'absolute', left: 66, top: 39, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
    <Text style={TEXT}>{`v${VERSION}`}</Text>
    {latest ? <Icon name="alert" size={11} color={colors.warn} /> : null}
    {latest ? <Text style={{ ...TEXT, color: colors.warn }}>{`v${latest}`}</Text> : null}
  </View>;
}
