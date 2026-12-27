import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Archive,
  ArchiveRestore,
  Bell,
  BellOff,
  Check,
  ChevronRight,
  Link2,
  Pencil,
  Search,
  Unlink,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../../lib/cn";
import { conversationDetail } from "../../../lib/conversationDetail";
import {
  conversationSubtitle,
  filterMembers,
  findDirectConversation,
  groupMembers,
  orderedMembers,
  resolveTypingActors,
  typingLabelFor,
  type GroupMember,
} from "../../../lib/groupChat";
import type { TypingParticipant } from "../../../lib/providers/types";
import { useI18n } from "../../../lib/i18n";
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
import { useAppStore } from "../../../lib/store";
import type { LightboxImage } from "../chat/BubbleImage";
import { ConversationAvatar, PersonAvatar } from "../ChatAvatars";
import { Avatar } from "../../ui/Avatar";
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
import { Switch } from "../../ui/Switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../ui/Tabs";
import { Tooltip } from "../../ui/Tooltip";
import { ContactFilesTab } from "./ContactFilesTab";
import { ContactLinkPicker } from "./ContactLinkPicker";

/** Acima deste número de membros a lista ganha pesquisa. */
const MEMBER_SEARCH_THRESHOLD = 8;
const EMPTY_TYPING_ACTORS: TypingParticipant[] = [];

/** Easing da entrada dos painéis Info/Ficheiros — igual ao do Schedule. */
const TAB_PANEL_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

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
  const setConversationArchived = useAppStore((s) => s.setConversationArchived);
  const setPersonArchived = useAppStore((s) => s.setPersonArchived);
  const linkConversations = useAppStore((s) => s.linkConversations);
  const unlinkConversationFromPerson = useAppStore((s) => s.unlinkConversationFromPerson);
  const renamePerson = useAppStore((s) => s.renamePerson);
  const setPersonNote = useAppStore((s) => s.setPersonNote);
  const setPersonAvatar = useAppStore((s) => s.setPersonAvatar);

  const [tab, setTab] = useState<"info" | "files">("info");
  const [memberQuery, setMemberQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  // Desassociar exige 2 cliques (estilo apagar mensagem): o 1.º arma, o 2.º
  // confirma; o tempo expira ao fim de 3 s.
  const [unlinkArmedId, setUnlinkArmedId] = useState<string | null>(null);
  const unlinkArmedRef = useRef<string | null>(null);
  const unlinkTimerRef = useRef<number | null>(null);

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
    if (!open) disarmUnlink();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(
    () => () => {
      if (unlinkTimerRef.current !== null) window.clearTimeout(unlinkTimerRef.current);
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

  /** Conversas abrangidas: as ligadas da pessoa, ou só a conversa ativa. */
  const linkedIds = useMemo(
    () => (person ? linked.map((c) => c.id) : [conversation.id]),
    [person, linked, conversation.id],
  );

  const activeArchived = isConversationArchived(conversation, overrides);
  const personArchived = person ? isPersonArchived(person, byId, overrides) : false;
  const archived = person ? personArchived : activeArchived;
  // Silenciar é por conversa (o store já guarda `mutedConversationIds` por id).
  const activeMuted = mutedConversationIds.includes(conversation.id);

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
    () => (isGroupDrawer ? orderedMembers(groupMembers(conversation)) : []),
    [isGroupDrawer, conversation],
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
  // DM de cada membro na MESMA conta/provider (id do membro = externalId da
  // DM). Sem DM correspondente a linha fica estática, com dica.
  const directDmByMember = useMemo(() => {
    const map = new Map<string, Conversation>();
    if (!isGroupDrawer) return map;
    for (const member of members) {
      if (member.isSelf) continue;
      const dm = findDirectConversation(member, conversation, visibleConversations);
      if (dm) map.set(member.id, dm);
    }
    return map;
  }, [isGroupDrawer, members, conversation, visibleConversations]);

  // Trocar de conversa limpa a pesquisa de membros e o estado transitório
  // (o painel já não remonta com a troca: vive fora da pane animada).
  useEffect(() => {
    setMemberQuery("");
    setTab("info");
    setPickerOpen(false);
    setEditingName(false);
    setAvatarMenuOpen(false);
    disarmUnlink();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id]);
  // Com poucos membros a pesquisa desaparece — limpa o filtro para não esconder linhas.
  useEffect(() => {
    if (!membersSearchable && memberQuery) setMemberQuery("");
  }, [membersSearchable, memberQuery]);

  const roleLabel = (member: GroupMember) =>
    member.role === "owner"
      ? t("chat.memberOwner")
      : member.role === "admin"
        ? t("chat.memberAdmin")
        : "";

  function memberRowContent(member: GroupMember, clickable: boolean) {
    const role = roleLabel(member);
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
            {member.name}
          </span>
          {member.isSelf && (
            <span className="shrink-0 text-[10.5px] font-medium leading-none text-ink-muted">
              {t("chat.you")}
            </span>
          )}
          {role && (
            <Badge
              variant="outline"
              className="ml-auto h-[18px] shrink-0 rounded-[7px] px-1.5 font-sans text-[9.5px] font-semibold"
            >
              {role}
            </Badge>
          )}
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
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            type="button"
            aria-label={t("chat.closeContactAria")}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-20 bg-black/20"
            onClick={onClose}
          />
          <motion.aside
            initial={{ x: 340 }}
            animate={{ x: 0 }}
            exit={{ x: 340 }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
            className="absolute right-0 top-0 z-30 flex h-full w-[320px] max-w-[88vw] flex-col overflow-y-auto border-l border-line bg-panel p-5 shadow-float"
            aria-label={t("chat.contactInfo")}
          >
            {/* Avatar principal (pessoa: editável com menu; conversa: avatar simples).
                Sem identificadores/badges de plataforma — esses ficam na sidebar. */}
            <div className="flex items-start justify-between gap-2">
              {person && avatarView ? (
                <Dropdown open={avatarMenuOpen} onOpenChange={setAvatarMenuOpen}>
                  <DropdownTrigger asChild>
                    <button
                      type="button"
                      aria-label={t("people.avatarEditAria")}
                      className="focus-aura group relative shrink-0 rounded-full"
                    >
                      <PersonAvatar
                        avatar={avatarView}
                        platforms={platforms}
                        size="xl"
                        showBadges={false}
                      />
                      <span
                        aria-hidden
                        className="absolute -bottom-1 -right-1 inline-flex size-6 items-center justify-center rounded-full border border-line bg-panel text-ink-secondary shadow-card transition-colors group-hover:text-ink"
                      >
                        <Pencil className="size-3" />
                      </span>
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
              ) : (
                <ConversationAvatar conversation={conversation} size="xl" showPlatformBadge={false} />
              )}
              <IconButton variant="ghost" size="sm" aria-label={t("chat.close")} onClick={onClose}>
                <X />
              </IconButton>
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
                    {personName}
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
            ) : (
              <h2 className="mt-2.5 truncate text-[17px] font-semibold leading-tight text-ink">
                {conversation.title}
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
            {detail && <p className="mt-1.5 text-[12px] leading-snug text-ink-muted">{detail}</p>}
            {groupDescription && (
              <p className="mt-1.5 text-[12px] leading-snug text-ink-secondary">
                {groupDescription}
              </p>
            )}

            <Tabs
              value={tab}
              onValueChange={(value) => setTab(value === "files" ? "files" : "info")}
              className="mt-3.5 gap-3.5"
            >
              {/* Switch igual ao Suggestions/Calendar do Schedule: contentor
                  rounded-[11px] p-0.5 e gatilhos h-7 text-[11.5px] com a
                  sombra de vidro no estado ativo. */}
              <TabsList className="grid w-full grid-cols-2 gap-0.5 rounded-[11px] p-0.5">
                <TabsTrigger
                  value="info"
                  className="h-7 min-w-0 truncate justify-center rounded-[8px] px-2 py-0 text-[11.5px] transition-colors data-[state=active]:shadow-[0_1px_0_var(--glass-highlight)]"
                >
                  {t("people.infoTab")}
                </TabsTrigger>
                <TabsTrigger
                  value="files"
                  className="h-7 min-w-0 truncate justify-center rounded-[8px] px-2 py-0 text-[11.5px] transition-colors data-[state=active]:shadow-[0_1px_0_var(--glass-highlight)]"
                >
                  {t("people.filesTab")}
                </TabsTrigger>
              </TabsList>

              <TabsContent value="info">
                <motion.div
                  initial={
                    reduceMotion ? false : { opacity: 0, filter: "blur(4px)", y: 6, scale: 0.97 }
                  }
                  animate={{ opacity: 1, filter: "blur(0px)", y: 0, scale: 1 }}
                  transition={
                    reduceMotion ? { duration: 0.01 } : { duration: 0.28, ease: TAB_PANEL_EASE }
                  }
                  style={{ transformOrigin: "top center" }}
                  className="space-y-4"
                >
                  {/* Membros (grupos): primeira secção do Info. Clicar num
                      membro abre a DM dele nesta conta/plataforma; sem DM a
                      linha é estática e explica porquê no tooltip. */}
                  {isGroupDrawer && members.length > 0 && (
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
                          {visibleMembers.map((member) => {
                            const dm = directDmByMember.get(member.id);
                            if (dm) {
                              return (
                                <li key={member.id}>
                                  <button
                                    type="button"
                                    onClick={() => selectConversation(dm.id)}
                                    aria-label={`${t("chat.openDmAria", { name: member.name })} · ${dm.platformName}`}
                                    className="focus-aura flex w-full items-center gap-2 rounded-[12px] px-1.5 py-1.5 text-left transition-colors hover:bg-inset/70"
                                  >
                                    {memberRowContent(member, true)}
                                  </button>
                                </li>
                              );
                            }
                            const role = roleLabel(member);
                            const label = [member.name, role, member.isSelf ? t("chat.you") : ""]
                              .filter(Boolean)
                              .join(", ");
                            if (member.isSelf) {
                              return (
                                <li
                                  key={member.id}
                                  className="flex items-center gap-2 rounded-[12px] px-1.5 py-1.5"
                                >
                                  {memberRowContent(member, false)}
                                </li>
                              );
                            }
                            return (
                              <li key={member.id}>
                                <Tooltip content={t("chat.noDmForMember")}>
                                  <div
                                    tabIndex={0}
                                    role="group"
                                    aria-label={`${label} — ${t("chat.noDmForMember")}`}
                                    className="focus-aura flex w-full cursor-default items-center gap-2 rounded-[12px] px-1.5 py-1.5"
                                  >
                                    {memberRowContent(member, false)}
                                  </div>
                                </Tooltip>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </section>
                  )}

                  {/* Silenciar: numa pessoa vive em cada card de conversa
                      (por chat); numa conversa solta/grupo o switch é o da
                      própria conversa. Arquivar fica no fim do separador. */}
                  {!person && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[13px] text-ink">{t("chat.muteNotifications")}</span>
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
                                        {c.title}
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

                  {/* Arquivar (pessoa inteira, ou conversa): última ação do
                      separador Info. */}
                  <Button variant="secondary" className="w-full" onClick={handleArchiveToggle}>
                    {archived ? (
                      <ArchiveRestore className="size-4" aria-hidden />
                    ) : (
                      <Archive className="size-4" aria-hidden />
                    )}
                    {archiveLabel}
                  </Button>
                </motion.div>
              </TabsContent>

              <TabsContent value="files">
                <motion.div
                  initial={
                    reduceMotion ? false : { opacity: 0, filter: "blur(4px)", y: 6, scale: 0.97 }
                  }
                  animate={{ opacity: 1, filter: "blur(0px)", y: 0, scale: 1 }}
                  transition={
                    reduceMotion ? { duration: 0.01 } : { duration: 0.28, ease: TAB_PANEL_EASE }
                  }
                  style={{ transformOrigin: "top center" }}
                  className="min-w-0"
                >
                  <ContactFilesTab
                    messagesByConversation={allMessages}
                    conversationIds={linkedIds}
                    onOpenImage={onOpenImage}
                  />
                </motion.div>
              </TabsContent>
            </Tabs>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
