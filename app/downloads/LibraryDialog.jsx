// The downloads already in the user's debrid account: pick one, tick its files, and they
// join the queue. It knows no service: it takes a client with library() and files() (state/torbox.js),
// and what a file becomes is state/debrid-library.js's.

import '../assets/Inter-Regular.ttf';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { formatDate2, formatPercent2 } from '../i18n/core.js';
import { fitBytes } from '../i18n/fit.js';
import { LATIN_IN_RTL, useLocale, useT } from '../i18n/index.js';
import { entriesOf } from '../state/debrid-library.js';
import { cancellation } from '../state/download-sources.js';
import { useNavActions } from '../state/nav.jsx';
import { formatBytes } from '../state/size.js';
import { Button2 } from '../ui/Button.jsx';
import { ButtonHints } from '../ui/ButtonHints.jsx';
import { FocusRing } from '../ui/FocusRing.jsx';
import { Icon } from '../ui/Icon.jsx';
import { HINT } from '../ui/Legend.jsx';
import { Spinner } from '../ui/Spinner.jsx';
import { colors } from '../ui/colors.js';
import { FocusScope, ScrollView, Text, View, VirtualList } from '@ps5-react/core';

const TEXT = { fontFamily: 'Inter-Regular', color: colors.fg };
const LINE = { numberOfLines: 1, ellipsizeMode: 'tail' };
const DETAIL = { ...TEXT, ...LINE, fontSize: 19, color: colors.muted, lineHeight: 26 };
// The focus ring is drawn 7 px outside a row and the ScrollView clips it, so the list has this much
// room around its rows, and what is outside the list is set in by as much.
const INSET = 12;
const ITEM_HINTS = [HINT.select, HINT.back];
const FILE_HINTS = [HINT.select, { button: 'square', label: 'download.button.idle' }, HINT.back];

const itemKey = item => `downloads:library:${item.key}`;

/** What `request` answers: { phase: "loading" | "failed" | "loaded" }, with its error or value; `retry` asks again. */
function useLoad(request) {
  const [state, setState] = useState({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const cancel = cancellation();
    let live = true;
    request({ signal: cancel.signal }).then(
      value => live && setState({ phase: 'loaded', value }),
      error => live && setState({ phase: 'failed', error: error.message }));
    return () => {
      live = false;
      cancel.cancel();
    };
  }, [attempt]);
  const retry = () => {
    setState({ phase: 'loading' });
    setAttempt(value => value + 1);
  };
  return [state, retry];
}

function Header({ icon, title, titleStyle, detail, children }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18, height: 76, paddingHorizontal: INSET }}>
    <Icon name={icon} size={44} color={colors.fg} />
    <View style={{ flex: 1, gap: 4 }}>
      <Text style={{ ...TEXT, ...LINE, fontSize: 32, fontWeight: 600, lineHeight: 42, ...titleStyle }}>{title}</Text>
      {detail ? <Text style={{ ...TEXT, fontSize: 20, color: colors.muted, lineHeight: 28 }}>{detail}</Text> : null}
    </View>
    {children}
  </View>;
}

function Footer({ hints, children }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 60, paddingHorizontal: INSET }}>
    {children}
    <View style={{ flex: 1 }}><ButtonHints hints={hints} /></View>
  </View>;
}

/** The middle of a view with no list to show: waiting, the failure with Retry, or that there is nothing. */
function Notice({ state, retry, loading, empty }) {
  const t = useT();
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 24 }}>
    {state.phase === 'loading' ? <Spinner size={40} /> : null}
    <Text style={{ ...TEXT, width: 900, textAlign: 'center', fontSize: 24, color: state.phase === 'failed' ? colors.fg : colors.muted, lineHeight: 36, numberOfLines: 4, ellipsizeMode: 'tail' }}>
      {state.phase === 'loading' ? loading : state.phase === 'failed' ? fitBytes(state.error) : empty}
    </Text>
    {state.phase === 'failed' ? <FocusScope autoFocus><Button2 label={t('downloads.action.retry')} focusKey="downloads:library:retry" onPress={retry} /></FocusScope> : null}
  </View>;
}

function List({ data, renderItem, autoFocus = true }) {
  return <FocusScope autoFocus={autoFocus}>
    <ScrollView style={{ flex: 1, padding: INSET }}>
      <VirtualList data={data} keyExtractor={row => row.key} itemHeight={56} rowGap={8} renderItem={renderItem} />
    </ScrollView>
  </FocusScope>;
}

function Row({ focusKey, onPress, lead, name, details, note }) {
  const { rtl } = useLocale();
  // A text of its own each: joined in one, a right-to-left line mixes the size's number with the date's.
  const shown = details.filter(Boolean);
  return <View focusKey={focusKey} onPress={onPress}
    style={state => [{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 20, borderRadius: 12, paddingHorizontal: 20, backgroundColor: colors.surface2 }, state.focused ? { backgroundColor: colors.surface3 } : null]}>
    <FocusRing />
    {lead}
    <View style={{ flex: 1 }}>
      <Text style={{ ...TEXT, ...LINE, ...rtl ? LATIN_IN_RTL : null, fontSize: 23, lineHeight: 32 }}>{fitBytes(name)}</Text>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {shown.map((detail, index) => <Fragment key={index}>
          {index ? <Text style={DETAIL}>·</Text> : null}
          <Text style={index === shown.length - 1 ? { ...DETAIL, flex: 1 } : DETAIL}>{fitBytes(detail)}</Text>
        </Fragment>)}
      </View>
    </View>
    {note}
  </View>;
}

function ItemRow({ item, onOpen }) {
  const t = useT();
  const waiting = item.progress !== null;
  return <Row focusKey={itemKey(item)} onPress={() => onOpen(item)} name={item.name}
    lead={<Icon name="folder" size={24} color={colors.muted} />}
    details={[item.sizeBytes && formatBytes(item.sizeBytes), item.addedAt && formatDate2(item.addedAt.slice(0, 10))]}
    note={item.ready ? null : <Text style={{ ...TEXT, fontSize: 20, color: waiting ? colors.info : colors.warn }}>
      {waiting ? t('add.library.fetching', { percent: formatPercent2(Math.floor(item.progress * 100)) }) : t('add.library.unavailable')}
    </Text>} />;
}

function FileRow({ entry, picked, onToggle }) {
  const t = useT();
  return <Row focusKey={`downloads:library:${entry.key}`} onPress={() => onToggle(entry.key)} name={entry.name}
    lead={<View style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 2, borderColor: picked ? colors.fg : colors.subtle, backgroundColor: picked ? colors.fg : colors.surface }}>
      {picked ? <Icon name="check" size={16} strokeWidth={3} color={colors.accentFg} /> : null}
    </View>}
    details={[formatBytes(entry.sizeBytes), entry.files.length > 1 && t('sources.parts', { count: entry.files.length }), entry.folder]} />;
}

function ItemsView({ client, service, name, inert, onOpen, onLink, onSetup }) {
  const t = useT();
  const [library, retry] = useLoad(options => client.library(options));
  const renderItem = useCallback(({ item }) => <ItemRow item={item} onOpen={onOpen} />, []);
  return <FocusScope inert={inert}>
    <View style={inert ? { flex: 1, gap: 12, display: 'none' } : { flex: 1, gap: 12 }}>
      <Header icon={service} title={t('add.library.title', { service: name })}>
        <Button2 label={t('add.library.enterLink')} icon="link" focusKey="downloads:library:link" onPress={onLink} />
        <Button2 label={t('add.modify')} icon="settings" variant="outline" focusKey="downloads:library:setup" onPress={onSetup} />
      </Header>
      {library.phase === 'loaded' && library.value.length
        ? <List data={library.value} renderItem={renderItem} />
        : <Notice state={library} retry={retry} loading={t('add.library.loading', { service: name })} empty={t('add.library.empty', { service: name })} />}
      <Footer hints={ITEM_HINTS} />
    </View>
  </FocusScope>;
}

/** The files of an open item. `chooseWhere` settles where they download, or gives null to stay here; `add` queues one entry and gives its job's id, or throws. */
function FilePicker({ entries, chooseWhere, add, onAdded, onBack }) {
  const t = useT();
  const only = entries.length === 1;
  const [{ picked, error }, setChoice] = useState({ picked: only ? [entries[0].key] : [], error: '' });
  const toggle = useCallback(key => setChoice(({ picked: keys }) => ({
    picked: keys.includes(key) ? keys.filter(value => value !== key) : [...keys, key], error: '',
  })), []);
  const renderItem = useCallback(({ item }) => <FileRow entry={item} picked={picked.includes(item.key)} onToggle={toggle} />, [picked]);
  const chosen = entries.filter(entry => picked.includes(entry.key));
  const download = async () => {
    const streamMode = await chooseWhere(chosen);
    if (streamMode === null) return;
    const ids = [], refused = [];
    for (const entry of chosen) {
      try {
        ids.push(add(entry, streamMode));
      } catch (failure) {
        refused.push({ key: entry.key, message: failure.message });
      }
    }
    if (refused.length) setChoice({ picked: refused.map(({ key }) => key), error: refused[0].message });
    else if (ids.length) onAdded(ids[0]);
  };
  const label = chosen.length ? t('add.library.download', {
    count: chosen.reduce((sum, entry) => sum + entry.files.length, 0),
    size: formatBytes(chosen.reduce((sum, entry) => sum + entry.sizeBytes, 0)),
  }) : t('add.library.choose');
  return <FocusScope onAction={action => {
    if (action === 'square') download();
    return true;
  }}>
    <List data={entries} renderItem={renderItem} autoFocus={!only} />
    {error ? <Text style={{ ...TEXT, paddingHorizontal: INSET, fontSize: 21, color: colors.warn, lineHeight: 30, numberOfLines: 2, ellipsizeMode: 'tail' }}>{fitBytes(error)}</Text> : null}
    <Footer hints={FILE_HINTS}>
      <Button2 label={label} variant={chosen.length ? 'primary' : 'secondary'} icon="download" focusKey="downloads:library:download" autoFocus={only} onPress={download} />
      <Button2 label={t('hints.back')} variant="outline" onPress={onBack} />
    </Footer>
  </FocusScope>;
}

function FilesView({ client, service, name, item, chooseWhere, add, onAdded, onBack }) {
  const t = useT();
  const { rtl } = useLocale();
  const [files, retry] = useLoad(async options => entriesOf(await client.files(item, options)));
  const entries = files.phase === 'loaded' ? files.value : [];
  return <FocusScope autoFocus><View style={{ flex: 1, gap: 12 }}>
    <Header icon={service} title={fitBytes(item.name)} titleStyle={rtl ? LATIN_IN_RTL : null} detail={entries.length ? t('files.summary', {
      count: entries.reduce((sum, entry) => sum + entry.files.length, 0),
      size: formatBytes(entries.reduce((sum, entry) => sum + entry.sizeBytes, 0)),
    }) : null} />
    {entries.length
      ? <FilePicker entries={entries} chooseWhere={chooseWhere} add={add} onAdded={onAdded} onBack={onBack} />
      : <>
        <Notice state={files} retry={retry} loading={t('add.library.filesLoading')} empty={item.progress === null ? t('add.library.unavailable') : t('add.library.noFiles', { service: name })} />
        <Footer hints={ITEM_HINTS}><Button2 label={t('hints.back')} variant="outline" autoFocus onPress={onBack} /></Footer>
      </>}
  </View></FocusScope>;
}

function LibraryDialog({ client, service, name, chooseWhere, add, onAdded, onLink, onSetup, onClose }) {
  const { focusLater } = useNavActions();
  // The item whose files are open, or null for the list, which stays mounted under them with its scroll.
  const [opened, setOpened] = useState(null);
  const back = () => {
    if (opened) {
      setOpened(null);
      focusLater(itemKey(opened));
    } else onClose();
    return true;
  };
  return <FocusScope trap autoFocus onBack={back} onAction={() => true}>
    <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 50, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000000f2' }}>
      <View style={{ width: 1380, height: 900, borderRadius: 18, borderWidth: 2, borderColor: colors.line, backgroundColor: colors.surface, padding: 32 }}>
        <ItemsView client={client} service={service} name={name} inert={opened !== null} onOpen={setOpened} onLink={onLink} onSetup={onSetup} />
        {opened ? <FilesView client={client} service={service} name={name} item={opened} chooseWhere={chooseWhere} add={add} onAdded={onAdded} onBack={back} /> : null}
      </View>
    </View>
  </FocusScope>;
}

export { LibraryDialog };
