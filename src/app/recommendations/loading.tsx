import { NativeRouteLoading } from "@/components/layout/NativeRouteFallback";
import { RouteSkeleton } from "@/app/RouteSkeleton";
import { shouldRenderSkeletons } from "@/components/loading/shouldRenderSkeletons";
import { siteRoutes } from "@/lib/routing/siteRoutes";

export default function Loading() {
  return (
    <NativeRouteLoading>
      {shouldRenderSkeletons() ? <RouteSkeleton pathname={siteRoutes.recommendations} /> : null}
    </NativeRouteLoading>
  );
}
