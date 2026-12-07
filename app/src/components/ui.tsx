/**
 * Shared UI kit: import everything from "../components/ui".
 * Each group lives in its own file; this module only re-exports.
 */
import type { ReactNode } from "react";
import { EmptyState } from "./Feedback";
import { ButtonLink } from "./Button";
import { useDocTitle } from "../lib/title";

export { eth, ethExact, ethN, short, fmtInt, mintedPct, rarityReady, useLoad, useAutoRetry, useRefreshOnVisible, Frost, Revealing, revealRetryMs, TokenImg, CollectionImg, Link, colLink, itemLink } from "./core";
export { Icon, Seal, ICON_NAMES, type IconName, type IconProps } from "./Icon";
export { Button, ButtonLink, IconButton, btnClass, type ButtonProps, type ButtonLinkProps, type IconButtonProps, type ButtonVariant, type ButtonSize } from "./Button";
export { Badge, OfficialBadge, RankChip, Chip, Kicker, StatusPill, type BadgeTone } from "./Badge";
export { Tooltip } from "./Tooltip";
export { Modal, Sheet, Menu, useFocusTrap, type ModalProps, type SheetProps, type MenuItem } from "./Overlay";
export { Skeleton, SkeletonText, SkeletonRows, EmptyState, Qelvin, Loading, Celebrate, QELVIN_POSES, Spinner, Progress, Callout, type QelvinPose, type QelvinProps } from "./Feedback";
export { Backdrop } from "./Backdrop";
export { WalletCapNote } from "./WalletCap";
export { Stat, Ticker, Change, Sparkline, Tabs, Seg, Table, Th, Td, SectionHead, CopyAddress, KeyValues, type TabItem } from "./Data";
export { Field, Input, PriceInput, Textarea, Select, Checkbox, Toggle, Stepper, type InputProps } from "./Form";
export { NftCard, NftCardSkeleton, CollectionAvatar, CollectionName, AccountRef, type NftCardProps } from "./NftCard";
export { useReducedMotion, useTicker, useInView, riseStyle } from "./motion";

/**
 * Shown instead of a collection or item page when the factory did not create the address
 * in the link. Nothing from that contract is shown, and no mint or buy is offered.
 */
export function NotCollectionWarning({ address }: { address: string }) {
  useDocTitle("Not a Qwaddle collection");
  return (
    <div className="page">
      <EmptyState
        as="h1"
        title="Not a Qwaddle collection"
        pose="think"
        action={
          <ButtonLink to="/" variant="primary">
            Back to Explore
          </ButtonLink>
        }
      >
        The link points to {address}, which was not made by the Qwaddle factory. We do not show its name, price or mint button.
        Do not send it any funds. Open collections from Explore instead.
      </EmptyState>
    </div>
  );
}

/** Legacy shorthand: an EmptyState with only a help line. */
export function Empty({ children }: { children: ReactNode }) {
  return <EmptyState compact>{children}</EmptyState>;
}
