import Avatar from "../Avatar";
import { handleOf, type Profile } from "../../lib/profiles";
import { memberNames, type ConversationSummary } from "../../lib/messages";

export type MiniProfile = Pick<Profile, "id" | "username" | "name" | "show_name" | "avatar_url" | "area">;
export type ProfileMap = Map<string, MiniProfile>;

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** A group's name, or the names of the people in it; for a one-to-one chat, the other person. */
export function chatTitle(kind: "direct" | "group", name: string | null, memberIds: string[], profiles: ProfileMap) {
  if (kind === "group") return name || memberNames(memberIds.map(id => profiles.get(id)).filter(Boolean).map(person => handleOf(person)));
  return handleOf(profiles.get(memberIds[0]));
}

/** The inbox line under a chat's name: "You: see you then", "Sam: nice", "Alex created the group". */
export function chatPreview(chat: ConversationSummary, me: string, profiles: ProfileMap) {
  if (!chat.last_body) return chat.kind === "group" ? "No messages yet" : "Say hi";
  const sender = chat.last_sender_id === me ? "You" : chat.last_sender_id ? handleOf(profiles.get(chat.last_sender_id), "Someone") : "Someone";
  if (chat.last_kind === "system") return `${sender} ${chat.last_body}`;
  if (chat.last_sender_id === me) return `You: ${chat.last_body}`;
  return chat.kind === "group" ? `${sender}: ${chat.last_body}` : chat.last_body;
}

/** One picture for a one-to-one chat, two overlapping ones for a group. */
export function ChatAvatar({ kind, memberIds, profiles }: { kind: "direct" | "group"; memberIds: string[]; profiles: ProfileMap }) {
  const people = memberIds.map(id => profiles.get(id) ?? { id, name: "?", avatar_url: null });
  if (kind === "direct" || people.length < 2) {
    const person = people[0] ?? { id: "empty", name: "?", avatar_url: null };
    return <Avatar name={handleOf(person, "?")} seed={person.id} src={person.avatar_url} />;
  }
  return (
    <span className="chat-avatar-group" aria-hidden="true">
      {people.slice(0, 2).map(person => <Avatar key={person.id} name={handleOf(person, "?")} seed={person.id} src={person.avatar_url} size="sm" />)}
    </span>
  );
}
