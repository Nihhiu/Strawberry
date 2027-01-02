import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Ban,
  ChevronRight,
  Link2,
  LoaderCircle,
  Pencil,
  Search,
  Unlink,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../../lib/cn";
import {
  buildSpaceIndex,
  spaceKeyOf,
  sortSpaceGroups,
} from "../../../lib/spaces";
import { conversationDetail } from "../../../lib/conversationDetail";
import {
  conversationSubtitle,
  filterMembers,
  groupMembers,
  orderedMembers,
  resolveTypingActors,
  typingLabelFor,
  type GroupMember,
} from "../../../lib/groupChat";
import type { TypingParticipant } from "../../../lib/providers/types";
import { useI18n } from "../../../lib/i18n";
import { resolvedSelfName, useProfileStore } from "../../../lib/profile";
import { compressImage } from "../../../lib/media/compressImage";
import {
  cleanPeople,
  isConversationArchived,
  isPersonArchived,
  personAvatarView,
  personDisplayName,
  personOfConversation,
  personPlatformSources,
  type Person,
} from "../../../lib/people";
import type { Conversation } from "../../../lib/providers/types";
import { effectiveCapabilities } from "../../../lib/extensions/conversationCapabilities";
import { useAppStore } from "../../../lib/store";
import type { LightboxImage } from "../chat/BubbleImage";
import { ChosenNameIcon, MemberRoleIcon } from "../chat/MemberRoleIcon";
import {
  SpaceMosaicAvatar,
  ConversationAvatar,
  PersonAvatar,
  PlatformBadge,
} from "../ChatAvatars";
import { Avatar, AvatarPhotoButton } from "../../ui/Avatar";
import { Tooltip } from "../../ui/Tooltip";
import { Badge } from "../../ui/Badge";
import { Button, IconButton } from "../../ui/Button";
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownRadioGroup,
  DropdownRadioItem,
  DropdownSeparator,
  DropdownTrigger,
} from "../../ui/Dropdown";
import { FocusVapor } from "../../ui/FocusVapor";
import { Input } from "../../ui/Input";
import { PhoneText } from "../../ui/PhoneText";
import { Switch } from "../../ui/Switch";
import { Tabs, TabsList, TabsTrigger } from "../../ui/Tabs";
import { MemberProfilePopover, type ProfileAnchor } from "../chat/MemberProfilePopover";
import { SpaceAnnounceIcon } from "./SpaceAnnounceIcon";
import { ContactFilesTab } from "./ContactFilesTab";
import { ContactLinkPicker } from "./ContactLinkPicker";

/** Acima deste número de membros a lista ganha pesquisa. */
const MEMBER_SEARCH_THRESHOLD = 8;
const EMPTY_TYPING_ACTORS: TypingParticipant[] = [];

/** Easing da entrada dos painéis Info/Ficheiros — igual ao do Schedule. */
const TAB_PANEL_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
/** Easing das transições de vista e do voo da identidade do grupo. */
const VIEW_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
/** O painel das tabs é único e controlado por nós (permite saída animada). */
const TAB_PANEL_ID = "contact-drawer-tabpanel";
const tabTriggerId = (tab: "info" | "files") => `contact-drawer-tab-${tab}`;

/** Caixa (px) relativa ao canto superior esquerdo do drawer. */
type HeroBox = { left: number; top: number; width: number; height: number };
type HeroGeometry = { avatar: HeroBox; title: HeroBox };
/** Onde a identidade do grupo aterra: na linha da comunidade ou no cabeçalho do grupo. */
type HeroTarget = "space-row" | "group-header";

interface HeroFlight {
  group: Conversation;
  from: HeroGeometry;
  to?: HeroGeometry;
  target: HeroTarget;
}

/**
 * Métricas dos dois destinos do voo: a linha da comunidade (avatar 32 px com
 * badge, título 12.5 px) e o cabeçalho do grupo (avatar 56 px sem badge,
 * título 17 px). O voo usa as métricas do DESTINO e começa escalado pelas
 * métricas da origem (a vista oposta).
 */
const HERO_TARGET_AVATAR_PX: Record<HeroTarget, number> = {
  "space-row": 32,
  "group-header": 56,
};
const HERO_SOURCE_AVATAR_PX: Record<HeroTarget, number> = {
  "space-row": 56,
  "group-header": 32,
};
const HERO_TARGET_FONT_PX: Record<HeroTarget, number> = {
  "space-row": 12.5,
  "group-header": 17,
};
const HERO_SOURCE_FONT_PX: Record<HeroTarget, number> = {
  "space-row": 17,
  "group-header": 12.5,
};
const HERO_TRANSITION = { duration: 0.38, ease: VIEW_EASE } as const;

function heroBox(el: Element, base: DOMRect): HeroBox {
  const rect = el.getBoundingClientRect();
  return {
    left: rect.left - base.left,
    top: rect.top - base.top,
    width: rect.width,
    height: rect.height,
  };
}

/** Vista ativa (durante o fade coexistem a que sai e a que entra). */
function viewRoot(scroller: HTMLElement, viewKey: string): HTMLElement {
  let match: HTMLElement | null = null;
  for (const view of scroller.querySelectorAll<HTMLElement>("[data-drawer-view]")) {
    if (view.dataset.drawerView === viewKey) match = view;
  }
  return match ?? scroller;
}

/** Mede o avatar e o título de um grupo dentro da vista atual. */
function measureGroupIdentity(
  root: HTMLElement,
  aside: HTMLElement,
  groupId: string,
): HeroGeometry | null {
  const avatar = root.querySelector<HTMLElement>(
    `[data-hero-avatar="${CSS.escape(groupId)}"]`,
  );
  const title = root.querySelector<HTMLElement>(
    `[data-hero-title="${CSS.escape(groupId)}"]`,
  );
  if (!avatar || !title) return null;
  const base = aside.getBoundingClientRect();
  const geometry = { avatar: heroBox(avatar, base), title: heroBox(title, base) };
  if (geometry.avatar.width < 1 || geometry.title.width < 1) return null;
  return geometry;
}

/** Só faz o voo quando a origem está de facto visível na área scrollável. */
function isIdentityVisible(scroller: HTMLElement, aside: HTMLElement, geometry: HeroGeometry) {
  const viewport = scroller.getBoundingClientRect();
  const base = aside.getBoundingClientRect();
  const avatarTop = base.top + geometry.avatar.top;
  const titleBottom = base.top + geometry.title.top + geometry.title.height;
  return avatarTop >= viewport.top - 0.5 && titleBottom <= viewport.bottom + 0.5;
}

/** Garante que a linha do grupo (destino do voo) está visível na lista. */
function revealHeroRow(scroller: HTMLElement, root: HTMLElement, groupId: string) {
  const row = root.querySelector<HTMLElement>(`[data-hero-row="${CSS.escape(groupId)}"]`);
  if (!row) return;
  const viewport = scroller.getBoundingClientRect();
  const rect = row.getBoundingClientRect();
  const pad = 12;
  if (rect.top < viewport.top + pad) {
    scroller.scrollTop -= viewport.top + pad - rect.top;
  } else if (rect.bottom > viewport.bottom - pad) {
    scroller.scrollTop += rect.bottom - (viewport.bottom - pad);
  }
}

/**
 * Identidade em voo entre o cabeçalho do grupo e a sua linha na comunidade.
 * Fica por cima da vista (que faz fade por baixo) para o avatar e o nome nunca
 * desaparecerem: o avatar encolhe/cresce e o título desliza até ao destino.
 */
function GroupMorphHero({
  hero,
  onComplete,
}: {
  hero: HeroFlight & { to: HeroGeometry };
  onComplete: () => void;
}) {
  const { group, from, to, target } = hero;
  const toRow = target === "space-row";
  const targetAvatar = HERO_TARGET_AVATAR_PX[target];
  const targetFont = HERO_TARGET_FONT_PX[target];
  const avatarScale = HERO_SOURCE_AVATAR_PX[target] / targetAvatar;
  const titleScale = HERO_SOURCE_FONT_PX[target] / targetFont;

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-40 overflow-hidden">
      <motion.div
        className="absolute left-0 top-0"
        style={{ width: targetAvatar, height: targetAvatar, transformOrigin: "top left" }}
        initial={{ x: from.avatar.left, y: from.avatar.top, scale: avatarScale }}
        animate={{ x: to.avatar.left, y: to.avatar.top, scale: 1 }}
        transition={HERO_TRANSITION}
      >
        <span className="relative inline-flex shrink-0 rounded-full">
          <ConversationAvatar
            conversation={group}
            size={toRow ? "row" : "xl"}
            showPlatformBadge={false}
          />
          {/* O badge de plataforma só existe na linha da comunidade: aparece
              ao aterrar (ou desaparece ao descolar em direção ao cabeçalho). */}
          <motion.span
            className="absolute -bottom-px -right-px inline-flex"
            initial={{ opacity: toRow ? 0 : 1 }}
            animate={{ opacity: toRow ? 1 : 0 }}
            transition={{ duration: 0.16, ease: "easeOut", delay: toRow ? 0.08 : 0 }}
          >
            <PlatformBadge
              conversation={group}
              size={14}
              className="border-[1.6px] border-panel"
            />
          </motion.span>
        </span>
      </motion.div>
      <motion.span
        className="absolute left-0 top-0 block whitespace-nowrap font-sans font-semibold text-ink"
        style={{
          width: to.title.width,
          fontSize: targetFont,
          lineHeight: 1.25,
          transformOrigin: "top left",
        }}
        initial={{ x: from.title.left, y: from.title.top, scale: titleScale }}
        animate={{ x: to.title.left, y: to.title.top, scale: 1 }}
        transition={HERO_TRANSITION}
        onAnimationComplete={onComplete}
      >
        <span className="block truncate">{group.title}</span>
      </motion.span>
    </div>
  );
}

interface ContactDrawerProps {
  /** Conversa ativa (a que está aberta na pane). */
  conversation: Conversation;
  open: boolean;
  onClose: () => void;
  onOpenImage: (image: LightboxImage) => void;
}

/** Tamanho máximo do avatar local depois de comprimido (data URL ≈ +33%). */
const AVATAR_LIMIT_BYTES = 160 * 1024;

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Leitura da imagem falhou"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Leitura da imagem falhou"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Painel lateral de detalhes (Info | Ficheiros) da conversa ativa.
 *
 * Numa DM ligada a uma pessoa, o painel é da PESSOA: avatar/nome editáveis,
 * lista de conversas ligadas (trocar de conversa sem fechar o painel,
 * desassociar), nota pessoal, arquivo da pessoa inteira (desarquivada por
 * qualquer mensagem nova numa das conversas) e ficheiros de todas as
 * conversas. Sem pessoa (DM solta ou grupo), funciona sobre a conversa:
 * silenciar, arquivar, plataforma/conta e anexos das mensagens carregadas.
 * Nunca mostra contagens, estados "offline" inventados nem ações stub.
 */
export function ContactDrawer({ conversation, open, onClose, onOpenImage }: ContactDrawerProps) {
  const { t } = useI18n();
  const reduceMotion = useReducedMotion() ?? false;
  const profileName = useProfileStore((s) => s.name);
  const localSelfName = resolvedSelfName(profileName);

  const allConversations = useAppStore((s) => s.conversations);
  const people = useAppStore((s) => s.people);
  const allMessages = useAppStore((s) => s.messages);
  const hiddenConversationIds = useAppStore((s) => s.hiddenConversationIds);
  const mutedConversationIds = useAppStore((s) => s.mutedConversationIds);
  const overrides = useAppStore((s) => s.conversationArchiveOverrides);
  const unreadConversationIds = useAppStore((s) => s.unreadConversationIds);
  const accounts = useAppStore((s) => s.accounts);
  const typing = useAppStore((s) => !!s.typingByConversation[conversation.id]);
  const typingParticipants = useAppStore(
    (s) => s.typingActorsByConversation[conversation.id] ?? EMPTY_TYPING_ACTORS,
  );

  const selectConversation = useAppStore((s) => s.selectConversation);
  const setConversationMuted = useAppStore((s) => s.setConversationMuted);
  const setConversationUnread = useAppStore((s) => s.setConversationUnread);
  const setConversationArchived = useAppStore((s) => s.setConversationArchived);
  const setPersonArchived = useAppStore((s) => s.setPersonArchived);
  const linkConversations = useAppStore((s) => s.linkConversations);
  const unlinkConversationFromPerson = useAppStore((s) => s.unlinkConversationFromPerson);
  const renamePerson = useAppStore((s) => s.renamePerson);
  const setPersonNote = useAppStore((s) => s.setPersonNote);
  const setPersonAvatar = useAppStore((s) => s.setPersonAvatar);
  const requestAuthorMessages = useAppStore((s) => s.requestAuthorMessages);
  const setConversationBlocked = useAppStore((s) => s.setConversationBlocked);
  const extensionCaps = useAppStore(
    (s) =>
      s.extensions.find((e) => e.manifest.id === conversation.providerId)?.manifest.capabilities,
  );

  const [tab, setTab] = useState<"info" | "files">("info");
  const [memberQuery, setMemberQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [profileMember, setProfileMember] = useState<GroupMember | null>(null);
  const [profileAnchor, setProfileAnchor] = useState<ProfileAnchor | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  // Desassociar exige 2 cliques (estilo apagar mensagem): o 1.º arma, o 2.º
  // confirma; o tempo expira ao fim de 3 s.
  const [unlinkArmedId, setUnlinkArmedId] = useState<string | null>(null);
  // Bloquear segue o mesmo gesto de 2 cliques de desassociar (arma 3 s).
  const [blockArmed, setBlockArmed] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  // Modo comunidade: o painel mostra os detalhe da comunidade (lista de
  // grupos) em vez dos detalhes do grupo ativo. Volta a grupo ao trocar de
  // conversa (efeito de reset por conversation.id) ou pelo botão "voltar".
  const [spaceMode, setSpaceMode] = useState(false);
  // Identidade do grupo em voo entre o cabeçalho e a linha da comunidade.
  const [hero, setHero] = useState<HeroFlight | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  // Foco a devolver quando a nova vista monta (o botão que abriu a vista
  // anterior deixa de existir durante a transição).
  const pendingFocusRef = useRef<"back" | "space-card" | null>(null);
  const unlinkArmedRef = useRef<string | null>(null);
  const unlinkTimerRef = useRef<number | null>(null);
  const blockTimerRef = useRef<number | null>(null);

  const disarmBlock = () => {
    if (blockTimerRef.current !== null) {
      window.clearTimeout(blockTimerRef.current);
      blockTimerRef.current = null;
    }
    setBlockArmed(false);
  };

  const disarmUnlink = () => {
    if (unlinkTimerRef.current !== null) {
      window.clearTimeout(unlinkTimerRef.current);
      unlinkTimerRef.current = null;
    }
    unlinkArmedRef.current = null;
    setUnlinkArmedId(null);
  };

  // Limpa o temporizador ao fechar o painel ou desmontar.
  useEffect(() => {
    if (!open) {
      disarmUnlink();
      disarmBlock();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  // Fechar o drawer a meio de um voo não pode deixar a identidade escondida
  // para a próxima abertura.
  useEffect(() => {
    if (!open) setHero(null);
  }, [open]);
  useEffect(
    () => () => {
      if (unlinkTimerRef.current !== null) window.clearTimeout(unlinkTimerRef.current);
      if (blockTimerRef.current !== null) window.clearTimeout(blockTimerRef.current);
    },
    [],
  );

  // Conversas visíveis (as removidas localmente não contam para a pessoa).
  const visibleConversations = useMemo(
    () => allConversations.filter((c) => !hiddenConversationIds.includes(c.id)),
    [allConversations, hiddenConversationIds],
  );

  const { byId, peopleClean } = useMemo(() => {
    const map = new Map(visibleConversations.map((c) => [c.id, c] as const));
    return { byId: map, peopleClean: cleanPeople(people, map) };
  }, [visibleConversations, people]);

  const person: Person | undefined =
    conversation.kind === "dm" ? personOfConversation(peopleClean, conversation.id) : undefined;

  const linked = useMemo(() => {
    if (!person) return [] as Conversation[];
    return person.conversationIds
      .map((id) => byId.get(id))
      .filter((c): c is Conversation => !!c);
  }, [person, byId]);

  // Comunidade da conversa ativa (só grupos): entrada derivada de todas as
  // conversas visíveis com o mesmo snapshot de comunidade.
  const spaceEntry = useMemo(() => {
    if (person) return undefined;
    const key = spaceKeyOf(conversation);
    return key ? buildSpaceIndex(visibleConversations).get(key) : undefined;
  }, [person, conversation, visibleConversations]);
  const inSpaceMode = spaceMode && !!spaceEntry;
  const drawerMode: "person" | "group" | "space" = person
    ? "person"
    : inSpaceMode
      ? "space"
      : "group";
  // A vista (grupo/comunidade/pessoa) troca por fade; a identidade do grupo
  // voa por cima entre o cabeçalho e a linha da comunidade. A tab ativa
  // persiste enquanto se navega dentro da mesma vista.
  const viewKey = `${conversation.id}:${drawerMode}`;
  const lastViewKeyRef = useRef(viewKey);
  // Enquanto o voo tem o cabeçalho como destino, a identidade real fica
  // invisível (mas ocupa o mesmo espaço) e o hero por cima é que a mostra.
  const hideHeaderHero =
    hero?.target === "group-header" && hero.group.id === conversation.id;

  // Depois de a nova vista montar: mede o destino do voo (fazendo scroll à
  // linha se preciso), ou repõe o topo quando a troca não tem identidade em voo.
  useLayoutEffect(() => {
    if (!open) return;
    const scroller = scrollRef.current;
    const aside = asideRef.current;
    if (!scroller || !aside) return;
    const viewChanged = lastViewKeyRef.current !== viewKey;
    lastViewKeyRef.current = viewKey;
    // Só reage à mudança de vista: atualizações do próprio voo (destino
    // medido / fim) não podem voltar a medir nem a repor o scroll.
    if (!viewChanged) return;
    if (!hero) {
      scroller.scrollTop = 0;
      return;
    }
    if (hero.to) return;
    if (reduceMotion) {
      setHero(null);
      scroller.scrollTop = 0;
      return;
    }
    const root = viewRoot(scroller, viewKey);
    if (hero.target === "space-row") revealHeroRow(scroller, root, hero.group.id);
    else scroller.scrollTop = 0;
    const to = measureGroupIdentity(root, aside, hero.group.id);
    if (to) setHero({ ...hero, to });
    else setHero(null);
  }, [viewKey, hero, open, reduceMotion]);

  /** Conversas abrangidas: grupos da comunidade (modo comunidade), as
   *  ligadas da pessoa, ou só a conversa ativa. */
  const linkedIds = useMemo(
    () =>
      inSpaceMode && spaceEntry
        ? spaceEntry.groups.map((c) => c.id)
        : person
          ? linked.map((c) => c.id)
          : [conversation.id],
    [inSpaceMode, spaceEntry, person, linked, conversation.id],
  );

  const activeArchived = isConversationArchived(conversation, overrides);
  const personArchived = person ? isPersonArchived(person, byId, overrides) : false;
  const archived = person ? personArchived : activeArchived;
  // Silenciar é por conversa (o store já guarda `mutedConversationIds` por id).
  const activeMuted = mutedConversationIds.includes(conversation.id);
  const spaceGroupsMuted =
    !!spaceEntry &&
    spaceEntry.groups.length > 0 &&
    spaceEntry.groups.every((g) => mutedConversationIds.includes(g.id));

  const personName = person ? personDisplayName(person, byId) : conversation.title;
  const avatarView = person ? personAvatarView(person, byId) : null;
  const platforms = person ? personPlatformSources(person, byId) : [];
  // Grupos com membros: «Grupo · N membros»; DMs mantêm o contexto limpo.
  const detail = conversationSubtitle(conversation, t("chat.groupCap"), (count) =>
    count === 1 ? t("chat.groupMembersOne") : t("chat.groupMembers", { count }),
  );

  // --- Grupos: membros, pesquisa e DM correspondente a cada um ---------------
  const isGroupDrawer = conversation.kind === "group";
  const groupDescription = isGroupDrawer ? conversation.description?.trim() ?? "" : "";
  const members = useMemo(
    () => (isGroupDrawer ? orderedMembers(groupMembers(conversation, localSelfName)) : []),
    [isGroupDrawer, conversation, localSelfName],
  );
  const typingActors = useMemo(
    () => (isGroupDrawer ? resolveTypingActors(typingParticipants, members) : []),
    [isGroupDrawer, typingParticipants, members],
  );
  const typingText =
    typingActors.length > 0
      ? typingLabelFor(typingActors, (key, vars) => t(key, vars))
      : t("chat.typing");
  const membersSearchable = members.length > MEMBER_SEARCH_THRESHOLD;
  const visibleMembers = useMemo(
    () =>
      membersSearchable
        ? filterMembers(members, memberQuery)
        : (members as GroupMember[]),
    [members, membersSearchable, memberQuery],
  );
  // Trocar de conversa limpa a pesquisa de membros e o estado transitório
  // (o painel já não remonta com a troca: vive fora da pane animada).
  useEffect(() => {
    setMemberQuery("");
    setTab("info");
    setPickerOpen(false);
    setEditingName(false);
    setAvatarMenuOpen(false);
    setProfileMember(null);
    setProfileAnchor(null);
    setSpaceMode(false);
    disarmUnlink();
    disarmBlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id]);
  // Com poucos membros a pesquisa desaparece — limpa o filtro para não esconder linhas.
  useEffect(() => {
    if (!membersSearchable && memberQuery) setMemberQuery("");
  }, [membersSearchable, memberQuery]);

  function openMemberProfile(member: GroupMember, row: HTMLElement) {
    const rect = row.getBoundingClientRect();
    setProfileAnchor({
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    });
    setProfileMember(member);
  }

  function memberRowContent(member: GroupMember, clickable: boolean) {
    return (
      <>
        <Avatar
          initials={member.initials}
          size="row"
          tone={member.tone}
          src={member.avatarUrl}
        />
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <span
            className={cn(
              "min-w-0 truncate text-[12.5px] font-semibold leading-tight",
              clickable ? "text-ink" : "text-ink-secondary",
            )}
          >
            <PhoneText value={member.name} />
          </span>
          {member.isSelf && (
            <Tooltip content={t("chat.thisIsYou")}>
              <span
                aria-label={t("chat.thisIsYou")}
                className="inline-flex shrink-0 text-ink-muted"
              >
                <UserRound className="size-3.5" aria-hidden />
              </span>
            </Tooltip>
          )}
          {!member.isSelf &&
            (member.nameSource === "profile" || member.nameSource === "fallback") && (
              <ChosenNameIcon />
            )}
          <MemberRoleIcon role={member.role} className="ml-auto" />
        </span>
        {clickable && (
          <ChevronRight className="size-3.5 shrink-0 text-ink-muted" aria-hidden />
        )}
      </>
    );
  }

  // Candidatos a «Associar conversa»: outras DMs visíveis e fora desta pessoa.
  const linkCandidates = useMemo(() => {
    const member = new Set(person?.conversationIds ?? [conversation.id]);
    return visibleConversations.filter((c) => c.kind === "dm" && !member.has(c.id));
  }, [visibleConversations, person, conversation.id]);

  // Nome da pessoa de cada conversa já ligada (dica «Em …» no seletor).
  const personNameByConversation = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of peopleClean) {
      const name = personDisplayName(p, byId);
      for (const cid of p.conversationIds) if (cid !== conversation.id) map.set(cid, name);
    }
    return map;
  }, [peopleClean, byId, conversation.id]);

  const unreadOf = (c: Conversation) =>
    unreadConversationIds.includes(c.id) && c.unread === 0 ? 1 : c.unread;

  const metaLine = (c: Conversation) => {
    const account = accounts.find((a) => a.id === (c.accountId ?? c.providerId));
    const label = account?.label?.trim();
    const cDetail = conversationDetail(c, t("chat.groupCap"));
    return [c.platformName, label && label !== c.platformName ? label : "", cDetail]
      .filter(Boolean)
      .join(" · ");
  };

  const archiveLabel = person
    ? archived
      ? t("people.unarchivePerson")
      : t("people.archivePerson")
    : archived
      ? t("sidebar.menu.unarchive")
      : t("sidebar.menu.archive");

  function handleArchiveToggle() {
    if (person) {
      setPersonArchived(person.id, !archived);
      toast(archived ? t("people.toastUnarchived") : t("people.toastArchived"), {
        action: {
          label: t("sidebar.toast.undo"),
          onClick: (e) => {
            e.preventDefault();
            setPersonArchived(person.id, archived);
          },
        },
      });
      return;
    }
    setConversationArchived(conversation.id, !archived);
    toast(archived ? t("sidebar.toast.unarchived") : t("sidebar.toast.archived"), {
      action: {
        label: t("sidebar.toast.undo"),
        onClick: (e) => {
          e.preventDefault();
          setConversationArchived(conversation.id, archived);
        },
      },
    });
  }

  /** Ref do cartão da comunidade: recebe o foco quando a vista do grupo monta. */
  function focusSpaceCardOnMount(node: HTMLButtonElement | null) {
    if (!node || pendingFocusRef.current !== "space-card") return;
    pendingFocusRef.current = null;
    node.focus({ preventScroll: true });
  }

  /** Ref do botão «Voltar ao grupo»: recebe o foco ao entrar na comunidade. */
  function focusBackButtonOnMount(node: HTMLButtonElement | null) {
    if (!node || pendingFocusRef.current !== "back") return;
    pendingFocusRef.current = null;
    node.focus({ preventScroll: true });
  }

  /** Mede a origem e prepara o voo da identidade do grupo para o destino. */
  function startHero(group: Conversation, target: HeroTarget) {
    if (reduceMotion) {
      setHero(null);
      return;
    }
    const scroller = scrollRef.current;
    const aside = asideRef.current;
    if (!scroller || !aside) {
      setHero(null);
      return;
    }
    const from = measureGroupIdentity(viewRoot(scroller, viewKey), aside, group.id);
    if (!from || !isIdentityVisible(scroller, aside, from)) {
      setHero(null);
      return;
    }
    setHero({ group, from, target });
  }

  function handleOpenSpace() {
    pendingFocusRef.current = "back";
    startHero(conversation, "space-row");
    setSpaceMode(true);
  }

  function handleBackToGroup() {
    pendingFocusRef.current = "space-card";
    startHero(conversation, "group-header");
    setSpaceMode(false);
  }

  /** Escolher um grupo na lista da comunidade abre-o e volta à vista do grupo. */
  function handleOpenGroup(group: Conversation) {
    pendingFocusRef.current = "space-card";
    startHero(group, "group-header");
    if (group.id !== conversation.id) setTab("info");
    selectConversation(group.id);
    setSpaceMode(false);
  }

  function handlePickLink(other: Conversation) {
    linkConversations(conversation.id, other.id);
    setPickerOpen(false);
  }

  function handleUnlink(target: Conversation) {
    unlinkConversationFromPerson(target.id);
    disarmUnlink();
    setEditingName(false);
    setPickerOpen(false);
    setAvatarMenuOpen(false);
  }

  /** 1.º clique arma a confirmação; 2.º clique (≤ 3 s) desassocia. */
  function handleUnlinkClick(target: Conversation) {
    if (unlinkArmedRef.current === target.id) {
      handleUnlink(target);
      return;
    }
    if (unlinkTimerRef.current !== null) window.clearTimeout(unlinkTimerRef.current);
    unlinkArmedRef.current = target.id;
    setUnlinkArmedId(target.id);
    unlinkTimerRef.current = window.setTimeout(() => {
      unlinkTimerRef.current = null;
      unlinkArmedRef.current = null;
      setUnlinkArmedId(null);
    }, 3000);
  }

  // Bloquear/desbloquear (Bridge v1.8): só em DMs e só quando a capability
  // `block` está nas efetivas desta conversa (manifesto ∩ declarado).
  const conversationIsBlocked =
    Boolean(conversation.blocked) || conversation.sendRestriction === "blocked";
  // Uma conversa já bloqueada pode sempre ser desbloqueada (o store permite),
  // mesmo que a bridge omita `block` nas capabilities dessa conversa.
  const canBlockConversation =
    conversation.kind === "dm" &&
    (conversationIsBlocked ||
      (extensionCaps
        ? effectiveCapabilities(extensionCaps, conversation.capabilities)
        : conversation.capabilities
      ).includes("block"));

  async function handleSetBlocked(next: boolean) {
    if (blockBusy) return;
    disarmBlock();
    setBlockBusy(true);
    try {
      await setConversationBlocked(conversation.id, next);
      toast.success(next ? t("chat.blockedToast") : t("chat.unblockedToast"));
    } catch (error) {
      toast.error(next ? t("chat.blockError") : t("chat.unblockError"), {
        description: error instanceof Error && error.message ? error.message : undefined,
      });
    } finally {
      setBlockBusy(false);
    }
  }

  /** 1.º clique arma a confirmação; 2.º clique (≤ 3 s) bloqueia. Desbloquear é direto. */
  function handleBlockClick() {
    if (blockBusy) return;
    if (conversationIsBlocked) {
      void handleSetBlocked(false);
      return;
    }
    if (blockArmed) {
      void handleSetBlocked(true);
      return;
    }
    if (blockTimerRef.current !== null) window.clearTimeout(blockTimerRef.current);
    setBlockArmed(true);
    blockTimerRef.current = window.setTimeout(() => {
      blockTimerRef.current = null;
      setBlockArmed(false);
    }, 3000);
  }

  function startEditingName() {
    if (!person) return;
    setNameDraft(personName);
    setEditingName(true);
  }

  function commitName(event?: FormEvent) {
    event?.preventDefault();
    if (!person) return;
    // Vazio (ou igual ao nome automático de uma pessoa sem nome próprio) → automático.
    const trimmed = nameDraft.trim();
    renamePerson(person.id, trimmed === personName && !person.name ? "" : trimmed);
    setEditingName(false);
  }

  const avatarValue = !person?.avatar
    ? "auto"
    : person.avatar.kind === "conversation"
      ? `conversation:${person.avatar.conversationId}`
      : "image";

  function handleAvatarPick(value: string) {
    if (!person) return;
    if (value === "auto") setPersonAvatar(person.id, null);
    else if (value.startsWith("conversation:")) {
      setPersonAvatar(person.id, {
        kind: "conversation",
        conversationId: value.slice("conversation:".length),
      });
    }
  }

  async function handleAvatarFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !person) return;
    try {
      // Comprime para um avatar pequeno (lado maior ≤ 1280, ≤ 160 KB) antes
      // de o guardar como data URL no estado persistido.
      const result = await compressImage(file, {
        limitBytes: AVATAR_LIMIT_BYTES,
        preset: "smaller",
        mustFit: true,
      });
      const dataUrl = await blobToDataUrl(result.blob);
      setPersonAvatar(person.id, { kind: "image", dataUrl });
    } catch {
      toast(t("people.avatarError"));
    }
  }

  return (
    <>
      <AnimatePresence>
      {open && (
        <>
          <motion.button
            type="button"
            aria-label={t("chat.closeContactAria")}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={reduceMotion ? { duration: 0.01 } : { duration: 0.2 }}
            className="absolute inset-0 z-20 bg-black/20"
            onClick={onClose}
          />
          <motion.aside
            ref={asideRef}
            initial={reduceMotion ? { opacity: 0 } : { x: 340 }}
            animate={reduceMotion ? { opacity: 1 } : { x: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { x: 340 }}
            transition={
              reduceMotion
                ? { duration: 0.12 }
                : { type: "spring", stiffness: 320, damping: 32 }
            }
            className="absolute right-0 top-0 z-30 flex h-full w-[320px] max-w-[88vw] flex-col overflow-hidden border-l border-line bg-panel shadow-float"
            aria-label={t("chat.contactInfo")}
          >
            {/* Fecho sempre visível, por cima da vista e do scroll: a moldura
                do drawer não desaparece durante o voo da identidade. */}
            <IconButton
              variant="ghost"
              size="sm"
              aria-label={t("chat.close")}
              tooltip={t("chat.close")}
              onClick={onClose}
              className="absolute right-5 top-5 z-30"
            >
              <X />
            </IconButton>
            {/* Zona scrollável: a vista faz fade por baixo do voo da
                identidade (avatar + título); o rodapé fica sempre visível. */}
            <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-5">
              <div className="grid min-w-0">
              <AnimatePresence initial={false}>
              <motion.div
                key={viewKey}
                data-drawer-view={viewKey}
                initial={{ opacity: 0 }}
                animate={{
                  opacity: 1,
                  transition: reduceMotion
                    ? { duration: 0.01 }
                    : hero
                      ? // O conteúdo entra por baixo enquanto a identidade voa:
                        // começa depois de o voo arrancar para não competir com ele.
                        { duration: 0.28, ease: VIEW_EASE, delay: 0.12 }
                      : { duration: 0.26, ease: VIEW_EASE },
                }}
                exit={{
                  opacity: 0,
                  pointerEvents: "none",
                  transition: reduceMotion
                    ? { duration: 0.01 }
                    : { duration: hero ? 0.18 : 0.16, ease: "easeIn" },
                }}
                className="col-start-1 row-start-1 min-w-0"
              >
            {/* Avatar principal: com foto, clicar abre a foto no lightbox
                (pessoa: o lápis separado mantém o menu de edição do avatar).
                Sem identificadores/badges de plataforma — esses ficam na sidebar.
                O fecho (X) vive fora da vista, fixo no canto superior direito. */}
            <div className="flex items-start gap-2">
              {person && avatarView ? (
                <div className="relative inline-flex shrink-0">
                  {avatarView.src ? (
                    <AvatarPhotoButton
                      label={t("chat.openAvatarPhotoAria", { name: personName })}
                      onOpen={() =>
                        onOpenImage({
                          url: avatarView.src as string,
                          name: personName,
                          meta: t("chat.photosMeta"),
                        })
                      }
                    >
                      <PersonAvatar
                        avatar={avatarView}
                        platforms={platforms}
                        size="xl"
                        showBadges={false}
                      />
                    </AvatarPhotoButton>
                  ) : (
                    <PersonAvatar
                      avatar={avatarView}
                      platforms={platforms}
                      size="xl"
                      showBadges={false}
                    />
                  )}
                  <Dropdown open={avatarMenuOpen} onOpenChange={setAvatarMenuOpen}>
                    <DropdownTrigger asChild>
                      <button
                        type="button"
                        aria-label={t("people.avatarEditAria")}
                        className="focus-aura absolute -bottom-1 -right-1 inline-flex size-6 items-center justify-center rounded-full border border-line bg-panel text-ink-secondary shadow-card transition-colors hover:text-ink"
                      >
                        <Pencil className="size-3" aria-hidden />
                      </button>
                    </DropdownTrigger>
                    <DropdownContent align="start" sideOffset={8} className="w-[248px]">
                      <DropdownRadioGroup value={avatarValue} onValueChange={handleAvatarPick}>
                        <DropdownRadioItem value="auto">{t("people.avatarAuto")}</DropdownRadioItem>
                        {linked.map((c) => (
                          <DropdownRadioItem key={c.id} value={`conversation:${c.id}`}>
                            <span className="flex items-center gap-2">
                              <ConversationAvatar conversation={c} size="xs" badgeSize={11} />
                              <span className="min-w-0 truncate">
                                {t("people.avatarFromConversation", { title: c.title })}
                              </span>
                            </span>
                          </DropdownRadioItem>
                        ))}
                      </DropdownRadioGroup>
                      <DropdownSeparator />
                      <DropdownItem icon={Upload} onSelect={() => avatarInputRef.current?.click()}>
                        {t("people.avatarUpload")}
                      </DropdownItem>
                    </DropdownContent>
                  </Dropdown>
                </div>
              ) : inSpaceMode && spaceEntry ? (
                spaceEntry.ref.avatarUrl ? (
                  <AvatarPhotoButton
                    label={t("chat.openAvatarPhotoAria", { name: spaceEntry.ref.title })}
                    onOpen={() =>
                      onOpenImage({
                        url: spaceEntry.ref.avatarUrl as string,
                        name: spaceEntry.ref.title,
                        meta: t("chat.photosMeta"),
                      })
                    }
                  >
                    <SpaceMosaicAvatar
                      groups={spaceEntry.groups}
                      space={spaceEntry.ref}
                      size="xl"
                      showPlatformBadge={false}
                    />
                  </AvatarPhotoButton>
                ) : (
                  <SpaceMosaicAvatar
                    groups={spaceEntry.groups}
                    space={spaceEntry.ref}
                    size="xl"
                    showPlatformBadge={false}
                  />
                )
              ) : (
                <span
                  data-hero-avatar={conversation.id}
                  className={cn("inline-flex shrink-0 rounded-full", hideHeaderHero && "invisible")}
                >
                  {conversation.avatarUrl ? (
                    <AvatarPhotoButton
                      label={t("chat.openAvatarPhotoAria", { name: conversation.title })}
                      onOpen={() =>
                        onOpenImage({
                          url: conversation.avatarUrl as string,
                          name: conversation.title,
                          meta: conversation.platformName,
                        })
                      }
                    >
                      <ConversationAvatar
                        conversation={conversation}
                        size="xl"
                        showPlatformBadge={false}
                      />
                    </AvatarPhotoButton>
                  ) : (
                    <ConversationAvatar
                      conversation={conversation}
                      size="xl"
                      showPlatformBadge={false}
                    />
                  )}
                </span>
              )}
            </div>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              tabIndex={-1}
              aria-hidden
              onChange={handleAvatarFile}
            />

            {/* Nome (pessoa: editável; conversa: título) */}
            {person ? (
              editingName ? (
                <form onSubmit={commitName} className="mt-2.5 flex items-center gap-1.5">
                  <Input
                    inputSize="sm"
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder={t("people.namePlaceholder")}
                    aria-label={t("people.namePlaceholder")}
                    autoFocus
                    wrapperClassName="min-w-0 flex-1 rounded-[12px]"
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setEditingName(false);
                      }
                    }}
                  />
                  <IconButton
                    type="submit"
                    variant="panel"
                    size="sm"
                    aria-label={t("people.nameSave")}
                    tooltip={t("people.nameSave")}
                  >
                    <Check />
                  </IconButton>
                  <IconButton
                    variant="ghost"
                    size="sm"
                    aria-label={t("people.nameCancel")}
                    tooltip={t("people.nameCancel")}
                    onClick={() => setEditingName(false)}
                  >
                    <X />
                  </IconButton>
                </form>
              ) : (
                <div className="mt-2.5 flex items-center gap-1">
                  <h2 className="min-w-0 truncate text-[17px] font-semibold leading-tight text-ink">
                    <PhoneText value={personName} />
                  </h2>
                  <IconButton
                    variant="ghost"
                    size="sm"
                    aria-label={t("people.nameEditAria")}
                    tooltip={t("people.nameEditAria")}
                    onClick={startEditingName}
                  >
                    <Pencil className="size-3.5" />
                  </IconButton>
                </div>
              )
            ) : inSpaceMode && spaceEntry ? (
              <h2 className="mt-2.5 truncate text-[17px] font-semibold leading-tight text-ink">
                {spaceEntry.ref.title}
              </h2>
            ) : (
              <h2 className="mt-2.5 truncate text-[17px] font-semibold leading-tight text-ink">
                <span
                  data-hero-title={conversation.id}
                  className={cn(
                    "inline-block max-w-full truncate align-top",
                    hideHeaderHero && "invisible",
                  )}
                >
                  <PhoneText value={conversation.title} />
                </span>
              </h2>
            )}

            {/* Presença só quando é real (a escrever / online); contexto se existir. */}
            {(typing || conversation.online === true) && (
              <p className="mt-1 flex items-center gap-1.5 text-[12px] leading-none">
                <span
                  aria-hidden
                  className={cn("size-1.5 shrink-0 rounded-full", typing ? "bg-berry" : "bg-success")}
                />
                <span className={cn("font-semibold", typing ? "text-berry" : "text-ink")}>
                  {typing ? typingText : t("chat.onlineCap")}
                </span>
              </p>
            )}
            {inSpaceMode && spaceEntry ? (
              <p className="mt-1.5 text-[12px] leading-snug text-ink-muted">
                {t("chat.space.badge")} ·{" "}
                {t("chat.space.groupsCount", { count: spaceEntry.groups.length })}
              </p>
            ) : (
              detail && <p className="mt-1.5 text-[12px] leading-snug text-ink-muted">{detail}</p>
            )}
            {inSpaceMode && spaceEntry ? (
              spaceEntry.ref.description && (
                <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary">
                  {spaceEntry.ref.description}
                </p>
              )
            ) : (
              groupDescription && (
                <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary">
                  {groupDescription}
                </p>
              )
            )}

            {/* Cartão da comunidade (modo grupo): resumo compacto; a
                descrição completa vive na vista da comunidade. */}
            {!inSpaceMode && spaceEntry && (
              <button
                ref={focusSpaceCardOnMount}
                type="button"
                aria-label={t("chat.space.openSpaceAria", {
                  name: spaceEntry.ref.title,
                })}
                onClick={handleOpenSpace}
                className="focus-aura group mt-4 flex w-full items-center gap-3 rounded-[12px] border border-line bg-inset/50 p-2.5 text-left transition-[background-color,border-color,transform] duration-150 hover:border-berry/40 hover:bg-inset motion-safe:active:scale-[0.99]"
              >
                <SpaceMosaicAvatar
                  groups={spaceEntry.groups}
                  space={spaceEntry.ref}
                  size="md"
                  ringClassName="border-panel"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold leading-tight text-ink">
                    {spaceEntry.ref.title}
                  </span>
                  <span className="mt-1 block text-[11.5px] font-medium leading-none text-ink-muted">
                    {t("chat.space.groupsCount", { count: spaceEntry.groups.length })}
                  </span>
                </span>
                <ChevronRight
                  className="size-4 shrink-0 text-ink-muted transition-[transform,color] duration-150 group-hover:text-ink motion-safe:group-hover:translate-x-0.5"
                  aria-hidden
                />
              </button>
            )}

            <Tabs
              value={tab}
              onValueChange={(value) => setTab(value === "files" ? "files" : "info")}
              className="mt-4 gap-3"
            >
              {/* Switch igual ao Suggestions/Calendar do Schedule: contentor
                  rounded-[11px] p-0.5 e gatilhos h-7 text-[11.5px] com a
                  sombra de vidro no estado ativo. */}
              <TabsList className="grid w-full grid-cols-2 gap-0.5 rounded-[11px] p-0.5">
                <TabsTrigger
                  value="info"
                  id={tabTriggerId("info")}
                  aria-controls={TAB_PANEL_ID}
                  className="h-7 min-w-0 truncate justify-center rounded-[8px] px-2 py-0 text-[11.5px] transition-colors data-[state=active]:shadow-[0_1px_0_var(--glass-highlight)]"
                >
                  {t("people.infoTab")}
                </TabsTrigger>
                <TabsTrigger
                  value="files"
                  id={tabTriggerId("files")}
                  aria-controls={TAB_PANEL_ID}
                  className="h-7 min-w-0 truncate justify-center rounded-[8px] px-2 py-0 text-[11.5px] transition-colors data-[state=active]:shadow-[0_1px_0_var(--glass-highlight)]"
                >
                  {t("people.filesTab")}
                </TabsTrigger>
              </TabsList>

              {/* Painel único controlado por nós (em vez de TabsContent, que
                  desmonta o inativo de imediato): permite saída + entrada. */}
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={tab}
                  role="tabpanel"
                  id={TAB_PANEL_ID}
                  aria-labelledby={tabTriggerId(tab)}
                  tabIndex={0}
                  initial={
                    reduceMotion
                      ? { opacity: 0 }
                      : { opacity: 0, filter: "blur(4px)", y: 6, scale: 0.97 }
                  }
                  animate={{
                    opacity: 1,
                    filter: "blur(0px)",
                    y: 0,
                    scale: 1,
                    transition: reduceMotion
                      ? { duration: 0.01 }
                      : { duration: 0.28, ease: TAB_PANEL_EASE },
                  }}
                  exit={{
                    opacity: 0,
                    filter: reduceMotion ? "blur(0px)" : "blur(2px)",
                    y: reduceMotion ? 0 : -4,
                    scale: reduceMotion ? 1 : 0.99,
                    transition: reduceMotion
                      ? { duration: 0.01 }
                      : { duration: 0.1, ease: "easeIn" },
                  }}
                  style={{ transformOrigin: "top center" }}
                  className={cn("min-w-0 outline-none", tab === "info" && "space-y-4")}
                >
                  {tab === "info" ? (
                    <>
                  {/* Membros (grupos): primeira secção do Info. Clicar num
                      membro abre a DM dele nesta conta/plataforma; sem DM a
                      linha é estática e explica porquê no tooltip. */}
                  {!inSpaceMode && isGroupDrawer && members.length > 0 && (
                    <section aria-label={t("chat.members")}>
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-[12px] font-semibold text-ink-secondary">
                          {t("chat.members")} · {members.length}
                        </h3>
                      </div>
                      {membersSearchable && (
                        <Input
                          inputSize="sm"
                          value={memberQuery}
                          onChange={(e) => setMemberQuery(e.target.value)}
                          placeholder={t("chat.membersSearchPlaceholder")}
                          aria-label={t("chat.membersSearchAria")}
                          leading={<Search />}
                          wrapperClassName="mt-2 rounded-[12px]"
                        />
                      )}
                      {visibleMembers.length === 0 ? (
                        <p className="mt-2 rounded-[12px] bg-inset/60 px-3 py-2.5 text-[12px] text-ink-muted">
                          {t("chat.membersEmpty")}
                        </p>
                      ) : (
                        <ul className="mt-1.5 space-y-0.5">
                          {visibleMembers.map((member) => (
                            <li key={member.id}>
                              <button
                                type="button"
                                onClick={(event) =>
                                  openMemberProfile(member, event.currentTarget)
                                }
                                data-profile-trigger={`member:${member.id}`}
                                aria-haspopup="dialog"
                                aria-label={`${t("chat.openMemberProfileAria", { name: member.name })}${
                                  member.isSelf ? ` · ${t("chat.thisIsYou")}` : ""
                                }`}
                                className="focus-aura flex w-full items-center gap-2 rounded-[12px] px-1.5 py-1.5 text-left transition-colors hover:bg-inset/70"
                              >
                                {memberRowContent(member, true)}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  )}

                  {/* Comunidade (modo comunidade): ações ao nível da
                      comunidade e a lista de todos os grupos. Clicar num
                      grupo abre esse grupo e volta aos detalhes do grupo. */}
                  {inSpaceMode && spaceEntry && (
                    <section>
                      {/* Ações ao nível da comunidade: silenciar (linha de
                          definição) e marcar tudo como lido (ícone com tooltip
                          no cabeçalho da lista, só com não lidos). */}
                      <div className="flex items-center justify-between gap-3 rounded-[12px] border border-line-soft bg-inset/40 px-3 py-2.5">
                        <span className="flex min-w-0 items-center gap-2 text-[12.5px] font-medium text-ink">
                          {spaceGroupsMuted ? (
                            <BellOff className="size-3.5 shrink-0 text-berry" aria-hidden />
                          ) : (
                            <Bell className="size-3.5 shrink-0 text-ink-muted" aria-hidden />
                          )}
                          <span className="truncate">{t("chat.space.muteAll")}</span>
                        </span>
                        <Switch
                          checked={spaceGroupsMuted}
                          onCheckedChange={(next) => {
                            for (const g of spaceEntry.groups) setConversationMuted(g.id, next);
                          }}
                          aria-label={t("chat.space.muteAll")}
                        />
                      </div>
                      <div className="mt-4 flex items-center justify-between gap-2">
                        <h3 className="text-[12px] font-semibold text-ink-secondary">
                          {t("chat.space.groupsTitle")}
                        </h3>
                        {spaceEntry.groups.some((g) => unreadOf(g) > 0) && (
                          <IconButton
                            variant="ghost"
                            size="sm"
                            aria-label={t("chat.space.markAllRead")}
                            tooltip={t("chat.space.markAllRead")}
                            onClick={() => {
                              for (const g of spaceEntry.groups) {
                                setConversationUnread(g.id, false);
                              }
                            }}
                            className="-mr-1"
                          >
                            <CheckCheck className="size-4" aria-hidden />
                          </IconButton>
                        )}
                      </div>
                      <ul className="mt-1 space-y-0.5">
                        {sortSpaceGroups(spaceEntry.groups).map((c) => {
                          const selected = c.id === conversation.id;
                          const hideRowHero =
                            hero?.target === "space-row" && hero.group.id === c.id;
                          return (
                            <li key={c.id}>
                              <button
                                type="button"
                                data-hero-row={c.id}
                                aria-label={t("chat.space.openGroupAria", { title: c.title })}
                                aria-current={selected ? "true" : undefined}
                                onClick={() => handleOpenGroup(c)}
                                className={cn(
                                  "focus-aura relative flex w-full items-center gap-2.5 overflow-hidden rounded-[12px] py-2 pl-3 pr-2 text-left transition-colors duration-150",
                                  selected ? "bg-berry/[0.06]" : "hover:bg-inset/70",
                                )}
                              >
                                {selected && (
                                  <span
                                    aria-hidden
                                    className="absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-berry"
                                  />
                                )}
                                <span
                                  data-hero-avatar={c.id}
                                  className={cn(
                                    "inline-flex shrink-0 rounded-full",
                                    hideRowHero && "invisible",
                                  )}
                                >
                                  <ConversationAvatar
                                    conversation={c}
                                    size="row"
                                    ringClassName="border-panel"
                                  />
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="flex min-w-0 items-center gap-1.5">
                                    <span
                                      data-hero-title={c.id}
                                      className={cn(
                                        "min-w-0 truncate text-[12.5px] font-semibold leading-tight text-ink",
                                        hideRowHero && "invisible",
                                      )}
                                    >
                                      <PhoneText value={c.title} />
                                    </span>
                                    {c.isSpaceAnnounce && <SpaceAnnounceIcon />}
                                  </span>
                                  <span className="mt-0.5 line-clamp-2 block text-[11px] font-normal leading-snug text-ink-secondary">
                                    {c.description?.trim() || metaLine(c)}
                                  </span>
                                </span>
                                <span className="flex shrink-0 items-center gap-1.5">
                                  {c.lastAtLabel && (
                                    <span className="font-mono text-[10px] font-medium leading-none text-ink-muted">
                                      {c.lastAtLabel}
                                    </span>
                                  )}
                                  {unreadOf(c) > 0 && (
                                    <Badge
                                      variant="count"
                                      className="h-5 min-w-5 rounded-[9px] px-1 font-mono text-[9px] font-bold"
                                    >
                                      {unreadOf(c) > 99 ? "99+" : unreadOf(c)}
                                    </Badge>
                                  )}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  )}

                  {/* Silenciar (conversa solta/grupo): linha de definição
                      separada; numa pessoa vive em cada card de conversa.
                      Arquivar vive no rodapé fixo do drawer. */}
                  {!person && !inSpaceMode && (
                    <div
                      className={cn(
                        "flex items-center justify-between gap-3",
                        isGroupDrawer &&
                          members.length > 0 &&
                          "border-t border-line pt-3.5",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2 text-[12.5px] font-medium text-ink">
                        {activeMuted ? (
                          <BellOff className="size-3.5 shrink-0 text-berry" aria-hidden />
                        ) : (
                          <Bell className="size-3.5 shrink-0 text-ink-muted" aria-hidden />
                        )}
                        <span className="truncate">{t("chat.muteNotifications")}</span>
                      </span>
                      <Switch
                        checked={activeMuted}
                        onCheckedChange={(next) => setConversationMuted(conversation.id, next)}
                        aria-label={t("chat.muteNotifications")}
                      />
                    </div>
                  )}

                  {/* Pessoa (só DMs): ligar/desligar conversas, trocar entre elas */}
                  {conversation.kind === "dm" && (
                    <section>
                      <h3 className="text-[12px] font-semibold text-ink-secondary">
                        {person ? t("people.conversationsTitle") : t("people.personSection")}
                      </h3>
                      {!person && (
                        <p className="mt-1.5 text-[11.5px] leading-snug text-ink-muted">
                          {t("people.linkHint")}
                        </p>
                      )}
                      {person && (
                        <ul className="mt-2 space-y-1">
                          {linked.map((c) => {
                            const active = c.id === conversation.id;
                            const unread = unreadOf(c);
                            const rowMuted = mutedConversationIds.includes(c.id);
                            const unlinkArmed = unlinkArmedId === c.id;
                            const muteLabel = rowMuted
                              ? t("sidebar.menu.unmute")
                              : t("sidebar.menu.mute");
                            return (
                              <li
                                key={c.id}
                                className={cn(
                                  "flex items-center gap-1 rounded-[12px] border py-1 pl-1.5 pr-0.5 transition-colors",
                                  active
                                    ? "border-berry/35 bg-berry/[0.05]"
                                    : "border-transparent hover:bg-inset/70",
                                )}
                              >
                                <button
                                  type="button"
                                  onClick={() => selectConversation(c.id)}
                                  aria-current={active ? "true" : undefined}
                                  aria-label={t("people.switchToAria", { title: c.title })}
                                  className="focus-aura flex min-w-0 flex-1 items-center gap-2 rounded-[10px] py-1 text-left"
                                >
                                  <ConversationAvatar conversation={c} size="row" badgeSize={13} />
                                  <span className="min-w-0 flex-1">
                                    <span className="flex items-center gap-1.5">
                                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold leading-tight text-ink">
                                        <PhoneText value={c.title} />
                                      </span>
                                      {unread > 0 && (
                                        <Badge
                                          variant="count"
                                          className="h-[18px] min-w-[18px] rounded-[8px] px-1 font-mono text-[9px] font-bold"
                                        >
                                          {unread > 99 ? "99+" : unread}
                                        </Badge>
                                      )}
                                    </span>
                                    <span className="mt-0.5 flex items-center gap-1 text-[10.5px] leading-tight text-ink-muted">
                                      <span className="min-w-0 truncate">{metaLine(c)}</span>
                                      <span aria-hidden className="shrink-0">
                                        ·
                                      </span>
                                      <span className="shrink-0 font-mono text-[9.5px]">
                                        {c.lastAtLabel}
                                      </span>
                                    </span>
                                  </span>
                                </button>
                                <IconButton
                                  variant="ghost"
                                  size="sm"
                                  aria-label={muteLabel}
                                  aria-pressed={rowMuted}
                                  tooltip={muteLabel}
                                  onClick={() => setConversationMuted(c.id, !rowMuted)}
                                  className={cn(rowMuted && "text-berry hover:text-berry")}
                                >
                                  {rowMuted ? (
                                    <BellOff className="size-3.5" aria-hidden />
                                  ) : (
                                    <Bell className="size-3.5" aria-hidden />
                                  )}
                                </IconButton>
                                <IconButton
                                  variant="ghost"
                                  size="sm"
                                  aria-label={
                                    unlinkArmed
                                      ? t("people.confirmUnlink")
                                      : t("people.unlinkAria", { title: c.title })
                                  }
                                  tooltip={
                                    unlinkArmed
                                      ? t("people.confirmUnlink")
                                      : t("people.unlinkConversation")
                                  }
                                  onClick={() => handleUnlinkClick(c)}
                                  className={cn(
                                    "relative overflow-hidden",
                                    unlinkArmed &&
                                      "delete-confirm-armed bg-[var(--accent-berry)] text-white hover:bg-[var(--accent-berry)] hover:text-white",
                                  )}
                                >
                                  <Unlink className="relative z-[1] size-3.5" aria-hidden />
                                  {unlinkArmed && (
                                    <span
                                      aria-hidden
                                      className="delete-confirm-bar pointer-events-none absolute bottom-0 left-0 z-[2] h-[2px] w-full origin-left rounded-full bg-white/90"
                                      style={{ animationDuration: "3000ms" }}
                                    />
                                  )}
                                </IconButton>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {pickerOpen ? (
                        <ContactLinkPicker
                          current={conversation}
                          candidates={linkCandidates}
                          personNameByConversation={personNameByConversation}
                          onPick={handlePickLink}
                          onClose={() => setPickerOpen(false)}
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPickerOpen(true)}
                          className="focus-aura mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-[12px] border border-dashed border-line-soft text-[12px] font-medium text-ink-secondary transition-colors hover:border-berry/40 hover:bg-inset/60 hover:text-ink"
                        >
                          <Link2 className="size-3.5" aria-hidden />
                          {t("people.linkConversation")}
                        </button>
                      )}
                    </section>
                  )}

                  {/* Nota pessoal (só da pessoa; local) */}
                  {person && (
                    <section>
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-[12px] font-semibold text-ink-secondary">
                          {t("people.noteTitle")}
                        </h3>
                        <span className="text-[10.5px] text-ink-muted">{t("people.noteHint")}</span>
                      </div>
                      <label className="focus-gradient focus-gradient-bordered mt-2 block rounded-[12px] border border-line-soft bg-panel text-ink">
                        <FocusVapor />
                        <textarea
                          value={person.note ?? ""}
                          onChange={(e) => setPersonNote(person.id, e.target.value)}
                          placeholder={t("people.notePlaceholder")}
                          aria-label={t("people.noteAria", { name: personName })}
                          rows={3}
                          className="w-full resize-none bg-transparent px-3 py-2 text-[12.5px] leading-snug text-ink outline-none placeholder:text-ink-muted focus-visible:outline-none"
                        />
                      </label>
                    </section>
                  )}

                  {/* Bloquear contacto (só DMs com capability `block`):
                      bloquear pede confirmação em 2 cliques (como
                      desassociar); desbloquear é direto. */}
                  {canBlockConversation && !inSpaceMode && (
                    <section aria-label={t("chat.blockSection")}>
                      <h3 className="text-[12px] font-semibold text-ink-secondary">
                        {t("chat.blockSection")}
                      </h3>
                      <div className="mt-2 flex items-center justify-between gap-3 rounded-[12px] border border-line-soft bg-inset/40 px-3 py-2.5">
                        <span className="flex min-w-0 items-center gap-2 text-[12.5px] font-medium text-ink">
                          <Ban
                            className={cn(
                              "size-3.5 shrink-0",
                              conversationIsBlocked ? "text-error" : "text-ink-muted",
                            )}
                            aria-hidden
                          />
                          <span className="truncate">
                            {conversationIsBlocked
                              ? t("chat.blockedTitle")
                              : t("chat.blockUser")}
                          </span>
                        </span>
                        <Button
                          size="sm"
                          variant={conversationIsBlocked ? "secondary" : "destructive"}
                          disabled={blockBusy}
                          onClick={handleBlockClick}
                          aria-label={
                            blockArmed && !conversationIsBlocked
                              ? t("chat.confirmBlock")
                              : conversationIsBlocked
                                ? t("chat.unblock")
                                : t("chat.blockUser")
                          }
                          className={cn(
                            "relative shrink-0 overflow-hidden",
                            blockArmed &&
                              !conversationIsBlocked &&
                              "delete-confirm-armed bg-[var(--accent-berry)] text-white hover:bg-[var(--accent-berry)] hover:text-white",
                          )}
                        >
                          {blockBusy && (
                            <LoaderCircle
                              className="size-3.5 animate-spin motion-reduce:animate-none"
                              aria-hidden
                            />
                          )}
                          {conversationIsBlocked
                            ? t("chat.unblock")
                            : blockArmed
                              ? t("chat.confirmBlock")
                              : t("chat.blockUser")}
                          {blockArmed && !conversationIsBlocked && (
                            <span
                              aria-hidden
                              className="delete-confirm-bar pointer-events-none absolute bottom-0 left-0 z-[2] h-[2px] w-full origin-left rounded-full bg-white/90"
                              style={{ animationDuration: "3000ms" }}
                            />
                          )}
                        </Button>
                      </div>
                      <p className="mt-1.5 text-[11.5px] leading-snug text-ink-muted">
                        {conversationIsBlocked ? t("chat.blockedDesc") : t("chat.blockHint")}
                      </p>
                    </section>
                  )}

                    </>
                  ) : (
                    <ContactFilesTab
                      messagesByConversation={allMessages}
                      conversationIds={linkedIds}
                      onOpenImage={onOpenImage}
                    />
                  )}
                </motion.div>
              </AnimatePresence>
            </Tabs>
              </motion.div>
              </AnimatePresence>
              </div>
            </div>

            {/* Rodapé fixo de ações: arquivar (pessoa/conversa) ou voltar ao
                grupo quando se está na vista do espaço. */}
            <div className="shrink-0 border-t border-line bg-panel px-5 py-3.5">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={inSpaceMode && spaceEntry ? "space" : "archive"}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={
                    reduceMotion
                      ? { duration: 0.01 }
                      : { duration: 0.16, ease: VIEW_EASE }
                  }
                >
                  {inSpaceMode && spaceEntry ? (
                    <Button
                      ref={focusBackButtonOnMount}
                      variant="secondary"
                      className="w-full"
                      onClick={handleBackToGroup}
                    >
                      <ArrowLeft className="size-4" aria-hidden />
                      {t("chat.space.backToGroup")}
                    </Button>
                  ) : (
                    <Button variant="secondary" className="w-full" onClick={handleArchiveToggle}>
                      {archived ? (
                        <ArchiveRestore className="size-4" aria-hidden />
                      ) : (
                        <Archive className="size-4" aria-hidden />
                      )}
                      {archiveLabel}
                    </Button>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Identidade do grupo em voo (avatar + título) por cima da vista. */}
            {hero?.to ? (
              <GroupMorphHero
                hero={{ ...hero, to: hero.to }}
                onComplete={() => setHero(null)}
              />
            ) : null}
          </motion.aside>
        </>
      )}
      </AnimatePresence>
      <MemberProfilePopover
        open={open && profileMember !== null}
        member={profileMember ?? undefined}
        anchor={profileAnchor}
        placement="side"
        conversation={conversation}
        onShowMessages={(member) => requestAuthorMessages(conversation.id, member.id)}
        onOpenImage={onOpenImage}
        onClose={() => {
          setProfileMember(null);
          setProfileAnchor(null);
        }}
      />
    </>
  );
}
