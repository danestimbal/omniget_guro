<!--
  The GuroHub teacher dashboard. TeacherDashboardHost in the root layout draws
  it over this page and keeps it alive while the teacher visits other pages,
  so this route has nothing of its own to show. The learner hub moved to
  /study/desk.
-->
<div class="teacher-placeholder" aria-hidden="true"></div>

<style>
  .teacher-placeholder {
    flex: 1;
    min-height: 0;
  }
</style>
